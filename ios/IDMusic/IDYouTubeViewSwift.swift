import Foundation
import UIKit
import WebKit
import AVFoundation
import MediaPlayer

private final class IDYTWeakScriptHandler: NSObject, WKScriptMessageHandler {
  weak var delegate: WKScriptMessageHandler?
  init(delegate: WKScriptMessageHandler) {
    self.delegate = delegate
    super.init()
  }
  func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
    delegate?.userContentController(userContentController, didReceive: message)
  }
}

@objc(IDYouTubeView)
@objcMembers
final class IDYouTubeView: UIView, WKScriptMessageHandler, WKNavigationDelegate {
  static weak var activeInstance: IDYouTubeView?

  private var webView: WKWebView!
  private var loadedVideoId: String = ""
  private var userPaused: Bool = false
  private var isPlayingNow: Bool = false
  private var wasPlayingBeforeInterruption: Bool = false
  private var currentTimeSec: Double = 0
  private var durationSec: Double = 0
  private var cachedArtworkURL: String = ""
  private var cachedArtwork: UIImage?
  private var remoteTargets: [(command: MPRemoteCommand, token: Any)] = []
  private var lastAppliedCustomJS: String = ""
  private var isCleanedUp: Bool = false
  private var lastSeekByTimestamp: TimeInterval = 0
  private var isOwningRemoteCommands: Bool = false
  private var lastEnsureTs: TimeInterval = 0
  private var lastRemoteNavTs: TimeInterval = 0
  private var lastPlayCmdTs: TimeInterval = 0
  private var lastPauseCmdTs: TimeInterval = 0
  private var lastAudioActivationTs: TimeInterval = 0

  var onYTEvent: (([String: Any]) -> Void)?

  var videoId: String? {
    didSet {
      let clean = sanitizedVideoId(videoId)
      guard !clean.isEmpty, clean != loadedVideoId else { return }
      IDYouTubeView.activeInstance = self
      loadedVideoId = clean
      userPaused = false
      isPlayingNow = true
      lastPlayCmdTs = Date().timeIntervalSince1970
      currentTimeSec = 0
      durationSec = 0
      activateAudioSession()
      claimRemoteCommands()
      updateNowPlayingInfo()
      scheduleNowPlayingReassertion(forVideoId: clean)
      // Deferred one runloop turn so every React prop (guardJSOverride, customInjectedJS...) is applied before the page loads
      DispatchQueue.main.async { [weak self] in
        guard let self = self, !self.isCleanedUp, self.loadedVideoId == clean else { return }
        self.loadOfficialIFramePlayer(videoId: clean)
      }
    }
  }

  var trackTitle: String? {
    didSet { updateNowPlayingInfo() }
  }

  var trackArtist: String? {
    didSet { updateNowPlayingInfo() }
  }

  var artworkURL: String? {
    didSet {
      let urlStr = (artworkURL ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
      if urlStr != cachedArtworkURL {
        cachedArtworkURL = urlStr
        cachedArtwork = nil
        fetchArtworkIfNeeded(urlStr, videoIdSnapshot: loadedVideoId)
      }
      updateNowPlayingInfo()
    }
  }

  /// OTA-updatable replacement for the built-in document-start guard script (applied on the next video load).
  var guardJSOverride: String?

  var customInjectedJS: String? {
    didSet {
      let js = (customInjectedJS ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
      guard !js.isEmpty, js != lastAppliedCustomJS else { return }
      lastAppliedCustomJS = js
      let script = WKUserScript(source: js, injectionTime: .atDocumentEnd, forMainFrameOnly: false)
      webView.configuration.userContentController.addUserScript(script)
      DispatchQueue.main.async { [weak self] in
        self?.webView.evaluateJavaScript(js, completionHandler: nil)
      }
    }
  }

  var command: String? {
    didSet {
      guard let raw = command, !raw.isEmpty else { return }
      let cmd: String
      if let sep = raw.firstIndex(of: "|") {
        let prefix = String(raw[..<sep])
        let suffix = String(raw[raw.index(after: sep)...])
        // Support both "seekBy:10|1735800001" and "1735800001|seekBy:10"
        if prefix.contains(":") || prefix == "play" || prefix == "pause" || prefix == "stop" || prefix == "toggle" {
          cmd = prefix
        } else {
          cmd = suffix
        }
      } else {
        cmd = raw
      }
      executePlayerCommand(cmd)
    }
  }

  override init(frame: CGRect) {
    super.init(frame: frame)
    commonInit()
  }

  required init?(coder: NSCoder) {
    super.init(coder: coder)
    commonInit()
  }

  deinit {
    cleanupResources()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil {
      if isCleanedUp {
        isCleanedUp = false
        setupObservers()
      }
      if !loadedVideoId.isEmpty {
        IDYouTubeView.activeInstance = self
        claimRemoteCommands()
      }
    } else {
      if IDYouTubeView.activeInstance === self {
        IDYouTubeView.activeInstance = nil
      }
    }
  }

  override func willMove(toSuperview newSuperview: UIView?) {
    super.willMove(toSuperview: newSuperview)
    if newSuperview == nil {
      cleanupResources()
    } else if isCleanedUp {
      isCleanedUp = false
      setupObservers()
    }
  }

  // MARK: Direct control API (called by IDYouTubeControl RCTBridgeModule)

  func controlPlay() {
    DispatchQueue.main.async { [weak self] in
      self?.executePlayerCommand("play")
    }
  }

  func controlPause() {
    DispatchQueue.main.async { [weak self] in
      self?.executePlayerCommand("pause")
    }
  }

  func controlTogglePlayPause() {
    DispatchQueue.main.async { [weak self] in
      guard let self = self else { return }
      self.executePlayerCommand(self.isPlayingNow && !self.userPaused ? "pause" : "play")
    }
  }

  func controlSeekBy(_ delta: Double) {
    DispatchQueue.main.async { [weak self] in
      guard let self = self, delta.isFinite else { return }
      let now = Date().timeIntervalSince1970
      if now - self.lastSeekByTimestamp < 0.25 {
        return
      }
      self.lastSeekByTimestamp = now
      let cur = self.currentTimeSec.isFinite ? self.currentTimeSec : 0
      let dur = self.durationSec.isFinite && self.durationSec > 0 ? self.durationSec : 1e9
      let target = max(0, min(dur, cur + delta))
      self.executePlayerCommand(String(format: "seek:%.3f", target))
    }
  }

  func controlSeekTo(_ seconds: Double) {
    DispatchQueue.main.async { [weak self] in
      guard let self = self, seconds.isFinite else { return }
      let dur = self.durationSec.isFinite && self.durationSec > 0 ? self.durationSec : 1e9
      let target = max(0, min(dur, seconds))
      self.executePlayerCommand(String(format: "seek:%.3f", target))
    }
  }

  func controlStopAndRelinquish() {
    DispatchQueue.main.async { [weak self] in
      guard let self = self else { return }
      self.executePlayerCommand("pause")
      self.releaseRemoteCommands()
      if IDYouTubeView.activeInstance === self {
        IDYouTubeView.activeInstance = nil
      }
    }
  }

  private func commonInit() {
    backgroundColor = .black

    let cfg = WKWebViewConfiguration()
    // Unify m.youtube.com behavior across iPhone and iPad
    if #available(iOS 13.0, *) {
      cfg.defaultWebpagePreferences.preferredContentMode = .mobile
    }
    cfg.allowsInlineMediaPlayback = true
    cfg.mediaTypesRequiringUserActionForPlayback = []
    cfg.allowsPictureInPictureMediaPlayback = false
    cfg.allowsAirPlayForMediaPlayback = true
    cfg.websiteDataStore = .default()

    let ucc = WKUserContentController()
    ucc.add(IDYTWeakScriptHandler(delegate: self), name: "idyt")

    // Inject visibility, background-audio anti-pause, __idytGetVideo, and mediaSession guard at documentStart
    let bgGuardScript = WKUserScript(
      source: Self.backgroundAudioGuardJS,
      injectionTime: .atDocumentStart,
      forMainFrameOnly: false
    )
    ucc.addUserScript(bgGuardScript)
    cfg.userContentController = ucc

    let wv = WKWebView(frame: bounds, configuration: cfg)
    wv.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    wv.backgroundColor = .black
    wv.isOpaque = false
    wv.scrollView.isScrollEnabled = false
    wv.scrollView.bounces = false
    wv.navigationDelegate = self
    addSubview(wv)
    webView = wv

    activateAudioSession()
    setupObservers()
  }

  private static let backgroundAudioGuardJS = """
  (function() {
    try {
      window.__idytUserPaused = false;
      var defineFalse = function(obj, prop) {
        try {
          Object.defineProperty(obj, prop, { get: function() { return false; }, configurable: true });
        } catch (e) {}
      };
      var defineVisible = function(obj, prop) {
        try {
          Object.defineProperty(obj, prop, { get: function() { return 'visible'; }, configurable: true });
        } catch (e) {}
      };
      defineFalse(document, 'hidden');
      defineFalse(document, 'webkitHidden');
      defineVisible(document, 'visibilityState');
      defineVisible(document, 'webkitVisibilityState');

      var blockedEvents = {
        visibilitychange: 1,
        webkitvisibilitychange: 1,
        pagehide: 1,
        freeze: 1,
        blur: 1
      };
      var origDocAdd = EventTarget.prototype.addEventListener;
      EventTarget.prototype.addEventListener = function(type, listener, options) {
        if ((this === document || this === window) && blockedEvents[String(type || '').toLowerCase()]) {
          return;
        }
        return origDocAdd.call(this, type, listener, options);
      };

      window.__idytGetVideo = function() {
        try {
          var main = document.querySelector('video.html5-main-video');
          if (main) return main;
          var vids = document.querySelectorAll('video');
          for (var i = 0; i < vids.length; i++) {
            var v = vids[i];
            if (v && (v.readyState > 0 || (Number.isFinite(v.duration) && v.duration > 0) || v.src)) {
              return v;
            }
          }
          return vids.length > 0 ? vids[0] : null;
        } catch (e) {
          return null;
        }
      };

      function safeSeekVideo(v, nextTime) {
        if (!v) return;
        var dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 1e9;
        var target = Math.max(0, Math.min(dur, Number.isFinite(nextTime) ? nextTime : 0));
        try { v.currentTime = target; } catch (e) {}
        var mp = document.getElementById('movie_player');
        if (mp && typeof mp.seekTo === 'function') {
          try { mp.seekTo(target, true); } catch (e) {}
        }
      }

      // Forward Lock Screen / Control Center mediaSession actions to native so they really control playback
      function postNative(o) {
        try { window.webkit.messageHandlers.idyt.postMessage(o); } catch (e) {}
      }
      function installMediaSessionHandlers() {
        try {
          var ms = navigator.mediaSession;
          if (!ms || typeof ms.setActionHandler !== 'function') return;
          var map = {
            play: function() { postNative({ type: 'media', action: 'play' }); },
            pause: function() { postNative({ type: 'media', action: 'pause' }); },
            seekforward: function(d) { postNative({ type: 'media', action: 'seekforward', value: (d && d.seekOffset) || 10 }); },
            seekbackward: function(d) { postNative({ type: 'media', action: 'seekbackward', value: (d && d.seekOffset) || 10 }); },
            seekto: function(d) { if (d && typeof d.seekTime === 'number') postNative({ type: 'media', action: 'seekto', value: d.seekTime }); },
            nexttrack: function() { postNative({ type: 'media', action: 'nexttrack' }); },
            previoustrack: function() { postNative({ type: 'media', action: 'previoustrack' }); }
          };
          for (var k in map) {
            try { ms.setActionHandler(k, map[k]); } catch (e) {}
          }
        } catch (e) {}
      }
      installMediaSessionHandlers();
      setInterval(installMediaSessionHandlers, 3000);

      // Sync commands and user-pause state into cross-origin YouTube iframes
      origDocAdd.call(window, 'message', function(ev) {
        try {
          var d = ev && ev.data;
          if (!d || !d.__idyt) return;
          var v = window.__idytGetVideo();
          var mp = document.getElementById('movie_player');
          if (d.__idyt === 'userPaused') {
            window.__idytUserPaused = !!d.value;
            if (window.__idytUserPaused) {
              if (v) { try { v.pause(); } catch (e) {} }
              if (mp && typeof mp.pauseVideo === 'function') { try { mp.pauseVideo(); } catch (e) {} }
            }
          } else if (d.__idyt === 'ensurePlay' || d.__idyt === 'play') {
            window.__idytUserPaused = false;
            if (mp && typeof mp.playVideo === 'function') { try { mp.playVideo(); } catch (e) {} }
            if (v && v.paused) {
              try {
                var pr = v.play();
                if (pr && typeof pr.catch === 'function') pr.catch(function() {});
              } catch (e) {}
            }
          } else if (d.__idyt === 'pause') {
            window.__idytUserPaused = true;
            if (mp && typeof mp.pauseVideo === 'function') { try { mp.pauseVideo(); } catch (e) {} }
            if (v) { try { v.pause(); } catch (e) {} }
          } else if (d.__idyt === 'bg') {
            window.__idytBg = !!d.value;
          } else if (d.__idyt === 'seekTo') {
            safeSeekVideo(v, parseFloat(d.value));
          } else if (d.__idyt === 'seekBy') {
            var cur = (v && Number.isFinite(v.currentTime)) ? v.currentTime : 0;
            safeSeekVideo(v, cur + (parseFloat(d.value) || 0));
          }
        } catch (e) {}
      }, false);

      // Background-only, rate-limited resume: NEVER fights the player while the app is in the foreground
      window.__idytBg = !!window.__idytInitialBg;
      var resumeTimes = [];
      document.addEventListener('pause', function(ev) {
        try {
          if (!window.__idytBg || window.__idytUserPaused) return;
          var target = ev && ev.target;
          if (!target || target.tagName !== 'VIDEO') return;
          var now = Date.now();
          resumeTimes = resumeTimes.filter(function(t) { return now - t < 4000; });
          if (resumeTimes.length >= 3) return;
          resumeTimes.push(now);
          setTimeout(function() {
            try {
              if (window.__idytBg && !window.__idytUserPaused && target.paused && !target.ended) {
                var p = target.play();
                if (p && typeof p.catch === 'function') p.catch(function() {});
              }
            } catch (e) {}
          }, 150);
        } catch (e) {}
      }, true);

      window.__idytEnsurePlay = function() {
        try {
          if (window.__idytUserPaused) return;
          var v = window.__idytGetVideo();
          if (v && v.paused) {
            var p = v.play();
            if (p && typeof p.catch === 'function') p.catch(function() {});
          }
          var ifs = document.querySelectorAll('iframe');
          for (var k = 0; k < ifs.length; k++) {
            try { ifs[k].contentWindow && ifs[k].contentWindow.postMessage({ __idyt: 'ensurePlay' }, '*'); } catch (e) {}
          }
          if (window.player && typeof window.player.playVideo === 'function') {
            window.player.playVideo();
          }
        } catch (e) {}
      };
    } catch (e) {}
  })();
  """

  private func setupObservers() {
    let nc = NotificationCenter.default
    nc.removeObserver(self)
    nc.addObserver(
      self,
      selector: #selector(handleDidEnterBackground),
      name: UIApplication.didEnterBackgroundNotification,
      object: nil
    )
    nc.addObserver(
      self,
      selector: #selector(handleWillEnterForeground),
      name: UIApplication.willEnterForegroundNotification,
      object: nil
    )
    nc.addObserver(
      self,
      selector: #selector(handleAudioInterruption(_:)),
      name: AVAudioSession.interruptionNotification,
      object: AVAudioSession.sharedInstance()
    )
    nc.addObserver(
      self,
      selector: #selector(handleRouteChange(_:)),
      name: AVAudioSession.routeChangeNotification,
      object: AVAudioSession.sharedInstance()
    )
  }

  private func cleanupResources() {
    if isCleanedUp { return }
    isCleanedUp = true
    NotificationCenter.default.removeObserver(self)
    releaseRemoteCommands()
    if IDYouTubeView.activeInstance === self {
      IDYouTubeView.activeInstance = nil
    }
    webView?.configuration.userContentController.removeScriptMessageHandler(forName: "idyt")
    webView?.stopLoading()
  }

  private func activateAudioSession(force: Bool = false) {
    let nowTs = Date().timeIntervalSince1970
    if !force && nowTs - lastAudioActivationTs < 0.6 { return }
    lastAudioActivationTs = nowTs
    let session = AVAudioSession.sharedInstance()
    do {
      // Strictly NO .mixWithOthers so Lock Screen / MPNowPlayingInfoCenter work reliably
      try session.setCategory(.playback, mode: .default, options: [])
      try session.setActive(true)
    } catch {
      try? session.setCategory(.playback)
      try? session.setActive(true)
    }
  }

  private func setBackgroundFlag(_ bg: Bool) {
    let flag = bg ? "true" : "false"
    let js = "window.__idytBg=" + flag + ";var ifs=document.querySelectorAll('iframe');for(var i=0;i<ifs.length;i++){try{ifs[i].contentWindow&&ifs[i].contentWindow.postMessage({__idyt:'bg',value:" + flag + "},'*');}catch(e){}}"
    webView?.evaluateJavaScript(js, completionHandler: nil)
  }

  private func syncUserPausedJS(_ paused: Bool) {
    let flag = paused ? "true" : "false"
    let js = "window.__idytUserPaused=" + flag + ";var ifs=document.querySelectorAll('iframe');for(var i=0;i<ifs.length;i++){try{ifs[i].contentWindow&&ifs[i].contentWindow.postMessage({__idyt:'userPaused',value:" + flag + "},'*');}catch(e){}}"
    webView?.evaluateJavaScript(js, completionHandler: nil)
  }

  @objc private func handleWillEnterForeground() {
    setBackgroundFlag(false)
  }

  private func emitRemoteNav(_ cmd: String) {
    let now = Date().timeIntervalSince1970
    if now - lastRemoteNavTs < 0.5 { return }
    lastRemoteNavTs = now
    onYTEvent?(["type": "remote", "command": cmd])
  }

  private func handleMediaSessionAction(_ action: String, value: Any?) {
    DispatchQueue.main.async { [weak self] in
      guard let self = self, !self.isCleanedUp else { return }
      let num = (value as? Double) ?? (value as? NSNumber)?.doubleValue ?? 0
      switch action {
      case "play": self.executePlayerCommand("play")
      case "pause": self.executePlayerCommand("pause")
      case "seekforward": self.controlSeekBy(num > 0 ? num : 10)
      case "seekbackward": self.controlSeekBy(-(num > 0 ? num : 10))
      case "seekto": if num.isFinite { self.controlSeekTo(num) }
      case "nexttrack": self.emitRemoteNav("next")
      case "previoustrack": self.emitRemoteNav("prev")
      default: break
      }
    }
  }

  @objc private func handleDidEnterBackground() {
    setBackgroundFlag(true)
    guard !userPaused, isPlayingNow, !loadedVideoId.isEmpty else { return }
    activateAudioSession(force: true)
    let delays: [TimeInterval] = [0.10, 0.35, 0.70]
    for delay in delays {
      DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
        guard let self = self, !self.isCleanedUp, !self.userPaused else { return }
        self.activateAudioSession()
        self.ensurePlaybackJS()
      }
    }
  }

  @objc private func handleAudioInterruption(_ note: Notification) {
    guard let info = note.userInfo,
          let typeRaw = info[AVAudioSessionInterruptionTypeKey] as? UInt,
          let type = AVAudioSession.InterruptionType(rawValue: typeRaw) else { return }

    DispatchQueue.main.async { [weak self] in
      guard let self = self, !self.isCleanedUp else { return }
      if type == .began {
        self.wasPlayingBeforeInterruption = self.isPlayingNow && !self.userPaused
        self.isPlayingNow = false
        self.updateNowPlayingInfo()
      } else if type == .ended {
        let optRaw = (info[AVAudioSessionInterruptionOptionKey] as? UInt) ?? 0
        let options = AVAudioSession.InterruptionOptions(rawValue: optRaw)
        if options.contains(.shouldResume) && self.wasPlayingBeforeInterruption && !self.userPaused {
          self.wasPlayingBeforeInterruption = false
          self.activateAudioSession(force: true)
          self.ensurePlaybackJS()
        }
      }
    }
  }

  @objc private func handleRouteChange(_ note: Notification) {
    guard let info = note.userInfo,
          let reasonRaw = info[AVAudioSessionRouteChangeReasonKey] as? UInt,
          let reason = AVAudioSession.RouteChangeReason(rawValue: reasonRaw) else { return }
    if reason == .oldDeviceUnavailable {
      DispatchQueue.main.async { [weak self] in
        guard let self = self, !self.isCleanedUp, !self.loadedVideoId.isEmpty else { return }
        self.executePlayerCommand("pause")
      }
    }
  }

  private func ensurePlaybackJS() {
    let nowTs = Date().timeIntervalSince1970
    if nowTs - lastEnsureTs < 0.2 { return }
    lastEnsureTs = nowTs
    let js = """
    try {
      if (!window.__idytUserPaused) {
        if (typeof window.__idytEnsurePlay === 'function') window.__idytEnsurePlay();
        var v = typeof window.__idytGetVideo === 'function' ? window.__idytGetVideo() : document.querySelector('video');
        if (v && v.paused) {
          var p = v.play();
          if (p && typeof p.catch === 'function') p.catch(function(){});
        }
      }
    } catch (e) {}
    """
    webView?.evaluateJavaScript(js, completionHandler: nil)
  }

  private func executePlayerCommand(_ cmd: String) {
    let safeCmd = cmd.replacingOccurrences(of: "'", with: "").replacingOccurrences(of: "\\", with: "")
    var instantEvent: [String: Any]? = nil

    if safeCmd == "pause" || safeCmd == "stop" {
      userPaused = true
      isPlayingNow = false
      lastPauseCmdTs = Date().timeIntervalSince1970
      instantEvent = ["type": "state", "state": "paused", "paused": true, "currentTime": currentTimeSec, "duration": durationSec]
    } else if safeCmd == "play" {
      userPaused = false
      isPlayingNow = true
      lastPlayCmdTs = Date().timeIntervalSince1970
      activateAudioSession()
      claimRemoteCommands()
      instantEvent = ["type": "state", "state": "playing", "paused": false, "currentTime": currentTimeSec, "duration": durationSec]
      scheduleNowPlayingReassertion(forVideoId: loadedVideoId)
    } else if safeCmd == "toggle" {
      executePlayerCommand(isPlayingNow && !userPaused ? "pause" : "play")
      return
    } else if safeCmd.hasPrefix("seekBy:"), let delta = Double(safeCmd.dropFirst(7)), delta.isFinite {
      controlSeekBy(delta)
      return
    } else if safeCmd.hasPrefix("seek:"), let t = Double(safeCmd.dropFirst(5)), t.isFinite {
      let dur = durationSec.isFinite && durationSec > 0 ? durationSec : 1e9
      let clamped = max(0, min(dur, t))
      currentTimeSec = clamped
      instantEvent = ["type": "progress", "currentTime": clamped, "duration": durationSec, "paused": !isPlayingNow]
    } else if safeCmd.hasPrefix("seekTo:"), let t = Double(safeCmd.dropFirst(7)), t.isFinite {
      let dur = durationSec.isFinite && durationSec > 0 ? durationSec : 1e9
      let clamped = max(0, min(dur, t))
      currentTimeSec = clamped
      instantEvent = ["type": "progress", "currentTime": clamped, "duration": durationSec, "paused": !isPlayingNow]
    }

    updateNowPlayingInfo()
    if let ev = instantEvent {
      DispatchQueue.main.async { [weak self] in
        self?.onYTEvent?(ev)
      }
    }

    let js: String
    if safeCmd == "pause" || safeCmd == "stop" {
      js = """
      window.__idytUserPaused = true;
      try { if (window.idytCmd) window.idytCmd('\(safeCmd)'); } catch (e) {}
      """
    } else if safeCmd == "play" {
      js = """
      window.__idytUserPaused = false;
      try { if (window.idytCmd) window.idytCmd('play'); } catch (e) {}
      """
    } else if safeCmd.hasPrefix("seek:") || safeCmd.hasPrefix("seekTo:") {
      let formatted = String(format: "%.3f", currentTimeSec)
      js = """
      try { if (window.idytCmd) window.idytCmd('seek:' + \(formatted)); } catch (e) {}
      """
    } else {
      js = "try { if(window.idytCmd)window.idytCmd('\(safeCmd)'); } catch (e) {}"
    }

    DispatchQueue.main.async { [weak self] in
      self?.webView?.evaluateJavaScript(js, completionHandler: nil)
    }
  }

  private func releaseRemoteCommands() {
    for item in remoteTargets {
      item.command.removeTarget(item.token)
    }
    remoteTargets.removeAll()
    isOwningRemoteCommands = false
  }

  private func claimRemoteCommands() {
    let cc = MPRemoteCommandCenter.shared()
    // Clear ALL previous targets (e.g., IDAudioModule or WebKit) so YouTube owns Lock Screen cleanly
    let allCommands: [MPRemoteCommand] = [
      cc.playCommand,
      cc.pauseCommand,
      cc.togglePlayPauseCommand,
      cc.nextTrackCommand,
      cc.previousTrackCommand,
      cc.skipForwardCommand,
      cc.skipBackwardCommand,
      cc.changePlaybackPositionCommand
    ]
    for cmd in allCommands {
      cmd.removeTarget(nil)
      cmd.isEnabled = true
    }
    remoteTargets.removeAll()
    isOwningRemoteCommands = true

    let playTok = cc.playCommand.addTarget { [weak self] _ in
      guard let self = self, !self.isCleanedUp else { return .commandFailed }
      DispatchQueue.main.async {
        self.executePlayerCommand("play")
      }
      return .success
    }
    remoteTargets.append((cc.playCommand, playTok))

    let pauseTok = cc.pauseCommand.addTarget { [weak self] _ in
      guard let self = self, !self.isCleanedUp else { return .commandFailed }
      DispatchQueue.main.async {
        self.executePlayerCommand("pause")
      }
      return .success
    }
    remoteTargets.append((cc.pauseCommand, pauseTok))

    let toggleTok = cc.togglePlayPauseCommand.addTarget { [weak self] _ in
      guard let self = self, !self.isCleanedUp else { return .commandFailed }
      DispatchQueue.main.async {
        self.executePlayerCommand(self.isPlayingNow && !self.userPaused ? "pause" : "play")
      }
      return .success
    }
    remoteTargets.append((cc.togglePlayPauseCommand, toggleTok))

    let nextTok = cc.nextTrackCommand.addTarget { [weak self] _ in
      guard let self = self, !self.isCleanedUp else { return .commandFailed }
      DispatchQueue.main.async {
        self.emitRemoteNav("next")
      }
      return .success
    }
    remoteTargets.append((cc.nextTrackCommand, nextTok))

    let prevTok = cc.previousTrackCommand.addTarget { [weak self] _ in
      guard let self = self, !self.isCleanedUp else { return .commandFailed }
      DispatchQueue.main.async {
        self.emitRemoteNav("prev")
      }
      return .success
    }
    remoteTargets.append((cc.previousTrackCommand, prevTok))

    cc.skipForwardCommand.preferredIntervals = [10]
    let skipFwdTok = cc.skipForwardCommand.addTarget { [weak self] event in
      guard let self = self, !self.isCleanedUp else { return .commandFailed }
      let step = (event as? MPSkipIntervalCommandEvent)?.interval ?? 10
      DispatchQueue.main.async {
        self.controlSeekBy(step > 0 ? step : 10)
      }
      return .success
    }
    remoteTargets.append((cc.skipForwardCommand, skipFwdTok))

    cc.skipBackwardCommand.preferredIntervals = [10]
    let skipBackTok = cc.skipBackwardCommand.addTarget { [weak self] event in
      guard let self = self, !self.isCleanedUp else { return .commandFailed }
      let step = (event as? MPSkipIntervalCommandEvent)?.interval ?? 10
      DispatchQueue.main.async {
        self.controlSeekBy(-(step > 0 ? step : 10))
      }
      return .success
    }
    remoteTargets.append((cc.skipBackwardCommand, skipBackTok))

    let seekTok = cc.changePlaybackPositionCommand.addTarget { [weak self] event in
      guard let self = self, !self.isCleanedUp, let e = event as? MPChangePlaybackPositionCommandEvent else {
        return .commandFailed
      }
      DispatchQueue.main.async {
        self.controlSeekTo(e.positionTime)
      }
      return .success
    }
    remoteTargets.append((cc.changePlaybackPositionCommand, seekTok))
  }

  private func scheduleNowPlayingReassertion(forVideoId vid: String) {
    let delays: [TimeInterval] = [0.30, 1.00]
    for delay in delays {
      DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
        guard let self = self, !self.isCleanedUp, self.loadedVideoId == vid else { return }
        if !self.isOwningRemoteCommands {
          self.claimRemoteCommands()
        }
        self.updateNowPlayingInfo()
      }
    }
  }

  private func updateNowPlayingInfo() {
    guard !loadedVideoId.isEmpty else { return }
    var info: [String: Any] = [
      MPMediaItemPropertyTitle: (trackTitle?.isEmpty == false ? trackTitle! : "iD Music"),
      MPMediaItemPropertyArtist: (trackArtist?.isEmpty == false ? trackArtist! : "YouTube Music"),
      MPNowPlayingInfoPropertyElapsedPlaybackTime: currentTimeSec.isFinite ? currentTimeSec : 0,
      MPNowPlayingInfoPropertyPlaybackRate: (isPlayingNow && !userPaused) ? 1.0 : 0.0
    ]
    if durationSec.isFinite && durationSec > 0 {
      info[MPMediaItemPropertyPlaybackDuration] = durationSec
    }
    if let img = cachedArtwork {
      info[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: img.size) { _ in img }
    }
    MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    MPNowPlayingInfoCenter.default().playbackState = (isPlayingNow && !userPaused) ? .playing : .paused
  }

  private func fetchArtworkIfNeeded(_ urlStr: String, videoIdSnapshot: String) {
    guard !urlStr.isEmpty else { return }
    if urlStr.hasPrefix("file://") || urlStr.hasPrefix("/") {
      let path = urlStr.replacingOccurrences(of: "file://", with: "")
      if let img = UIImage(contentsOfFile: path) {
        cachedArtwork = img
        updateNowPlayingInfo()
      }
      return
    }
    guard let url = URL(string: urlStr) else { return }
    URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
      guard let self = self, let data = data, let img = UIImage(data: data) else { return }
      DispatchQueue.main.async {
        guard self.cachedArtworkURL == urlStr, self.loadedVideoId == videoIdSnapshot else { return }
        self.cachedArtwork = img
        self.updateNowPlayingInfo()
      }
    }.resume()
  }

  private func sanitizedVideoId(_ raw: String?) -> String {
    guard let raw = raw else { return "" }
    let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_")
    var out = ""
    for scalar in raw.unicodeScalars.prefix(20) {
      if allowed.contains(scalar) {
        out.unicodeScalars.append(scalar)
      }
    }
    return out
  }

  private func installUserScriptsForLoad() {
    let ucc = webView.configuration.userContentController
    ucc.removeAllUserScripts()
    let override = (guardJSOverride ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let bgLiteral = UIApplication.shared.applicationState == .background ? "true" : "false"
    let guardSource = "window.__idytInitialBg=" + bgLiteral + ";\n" + (override.isEmpty ? Self.backgroundAudioGuardJS : override)
    ucc.addUserScript(WKUserScript(source: guardSource, injectionTime: .atDocumentStart, forMainFrameOnly: false))
    if !lastAppliedCustomJS.isEmpty {
      ucc.addUserScript(WKUserScript(source: lastAppliedCustomJS, injectionTime: .atDocumentEnd, forMainFrameOnly: false))
    }
  }

  private func loadOfficialIFramePlayer(videoId vid: String) {
    installUserScriptsForLoad()
    let html = """
    <!DOCTYPE html><html><head>
    <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
    <meta name="referrer" content="strict-origin-when-cross-origin">
    <style>
    html,body{margin:0;padding:0;width:100%;height:100%;background:#000;overflow:hidden;}
    #player{position:fixed;inset:0;width:100%;height:100%;}
    </style></head><body>
    <div id="player"></div>
    <script src="https://www.youtube.com/iframe_api"></script>
    <script>
    var player=null,timer=null;
    function post(o){try{window.webkit.messageHandlers.idyt.postMessage(o);}catch(e){}}
    function onYouTubeIframeAPIReady(){
      player=new YT.Player('player',{
        width:'100%',height:'100%',
        videoId:'\(vid)',
        playerVars:{autoplay:1,playsinline:1,controls:1,rel:0,modestbranding:1,origin:'https://idaghamin.app',enablejsapi:1},
        events:{
          onReady:function(e){post({type:'ready'});try{if(window.__idytUserPaused){e.target.pauseVideo();}else{e.target.playVideo();}}catch(err){}startTick();},
          onStateChange:function(e){
            var s='unknown';
            if(e.data===1)s='playing';
            else if(e.data===2)s='paused';
            else if(e.data===3)s='buffering';
            else if(e.data===0)s='ended';
            post({type:'state',state:s,paused:(s==='paused')});
          },
          onError:function(e){post({type:'error',code:e.data||0});}
        }
      });
    }
    function startTick(){
      if(timer)clearInterval(timer);
      timer=setInterval(function(){
        if(!player||typeof player.getCurrentTime!=='function')return;
        var c=player.getCurrentTime();
        var d=player.getDuration();
        post({type:'progress',currentTime:Number.isFinite(c)?c:0,duration:Number.isFinite(d)?d:0});
      },250);
    }
    function syncPauseFlag(paused){
      window.__idytUserPaused=!!paused;
      try{
        var ifr=player&&typeof player.getIframe==='function'?player.getIframe():document.querySelector('iframe');
        if(ifr&&ifr.contentWindow)ifr.contentWindow.postMessage({__idyt:'userPaused',value:!!paused},'*');
      }catch(e){}
    }
    window.idytCmd=function(cmd){
      if(!player)return;
      if(cmd==='play'&&player.playVideo){syncPauseFlag(false);player.playVideo();}
      else if(cmd==='pause'&&player.pauseVideo){syncPauseFlag(true);player.pauseVideo();}
      else if(cmd==='stop'&&player.stopVideo){syncPauseFlag(true);player.stopVideo();}
      else if(cmd.indexOf('seek:')===0&&player.seekTo){
        var t=parseFloat(cmd.slice(5));if(Number.isFinite(t))player.seekTo(Math.max(0,t),true);
      }
    };
    </script></body></html>
    """
    webView.loadHTMLString(html, baseURL: URL(string: "https://idaghamin.app"))
  }

  // MARK: - WKScriptMessageHandler
  func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
    guard let body = message.body as? [String: Any] else { return }
    if let type = body["type"] as? String {
      if type == "media", let action = body["action"] as? String {
        handleMediaSessionAction(action, value: body["value"])
        return
      }
      let nowTs = Date().timeIntervalSince1970
      if type == "progress" {
        if let c = body["currentTime"] as? Double, c.isFinite { currentTimeSec = c }
        if let d = body["duration"] as? Double, d.isFinite, d > 0 { durationSec = d }
      } else if type == "state", let st = body["state"] as? String {
        if st == "playing" {
          if userPaused {
            // Stale "playing" right after our own pause command: ignore it completely
            if nowTs - lastPauseCmdTs < 1.2 { return }
            userPaused = false
            syncUserPausedJS(false)
          }
          isPlayingNow = true
          updateNowPlayingInfo()
        } else if st == "paused" {
          let appActive = UIApplication.shared.applicationState == .active
          if !userPaused && !appActive {
            ensurePlaybackJS()
            return
          }
          // Stale "paused" right after our own play command: ignore it completely
          if !userPaused && nowTs - lastPlayCmdTs < 1.2 { return }
          isPlayingNow = false
          if appActive && !userPaused {
            // Paused by the user through the player's own controls: remember it so background logic never fights it
            userPaused = true
            syncUserPausedJS(true)
          }
          updateNowPlayingInfo()
        } else if st == "ended" {
          isPlayingNow = false
          updateNowPlayingInfo()
        }
      }
    }
    onYTEvent?(body)
  }
}
