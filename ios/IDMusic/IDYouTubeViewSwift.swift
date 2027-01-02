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
final class IDYouTubeView: UIView, WKScriptMessageHandler, WKNavigationDelegate {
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

  @objc var onYTEvent: (([String: Any]) -> Void)?

  @objc var videoId: String? {
    didSet {
      let clean = sanitizedVideoId(videoId)
      guard !clean.isEmpty, clean != loadedVideoId else { return }
      loadedVideoId = clean
      userPaused = false
      isPlayingNow = true
      currentTimeSec = 0
      durationSec = 0
      activateAudioSession()
      loadOfficialIFramePlayer(videoId: clean)
      updateNowPlayingInfo()
    }
  }

  @objc var trackTitle: String? {
    didSet { updateNowPlayingInfo() }
  }

  @objc var trackArtist: String? {
    didSet { updateNowPlayingInfo() }
  }

  @objc var artworkURL: String? {
    didSet {
      let urlStr = (artworkURL ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
      if urlStr != cachedArtworkURL {
        cachedArtworkURL = urlStr
        cachedArtwork = nil
        fetchArtworkIfNeeded(urlStr)
      }
      updateNowPlayingInfo()
    }
  }

  @objc var customInjectedJS: String? {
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

  @objc var command: String? {
    didSet {
      guard let raw = command, !raw.isEmpty else { return }
      let cmd: String
      if let sep = raw.firstIndex(of: "|") {
        cmd = String(raw[raw.index(after: sep)...])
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

  override func willMove(toSuperview newSuperview: UIView?) {
    super.willMove(toSuperview: newSuperview)
    if newSuperview == nil {
      cleanupResources()
    } else if isCleanedUp {
      isCleanedUp = false
      setupObserversAndRemoteCommands()
    }
  }

  private func commonInit() {
    backgroundColor = .black

    let cfg = WKWebViewConfiguration()
    cfg.allowsInlineMediaPlayback = true
    cfg.mediaTypesRequiringUserActionForPlayback = []
    cfg.allowsPictureInPictureMediaPlayback = false
    cfg.allowsAirPlayForMediaPlayback = true
    cfg.websiteDataStore = .default()

    let ucc = WKUserContentController()
    ucc.add(IDYTWeakScriptHandler(delegate: self), name: "idyt")

    // Inject visibility & background-audio anti-pause script at documentStart into ALL frames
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
    setupObserversAndRemoteCommands()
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

      // Allow main frame to sync user-pause state into cross-origin YouTube iframes
      origDocAdd.call(window, 'message', function(ev) {
        try {
          var d = ev && ev.data;
          if (d && d.__idyt === 'userPaused') {
            window.__idytUserPaused = !!d.value;
            if (window.__idytUserPaused) {
              var vids = document.querySelectorAll('video');
              for (var i = 0; i < vids.length; i++) {
                try { vids[i].pause(); } catch (e) {}
              }
            }
          } else if (d && d.__idyt === 'ensurePlay') {
            window.__idytUserPaused = false;
            var pVids = document.querySelectorAll('video');
            for (var j = 0; j < pVids.length; j++) {
              try {
                if (pVids[j].paused) {
                  var pr = pVids[j].play();
                  if (pr && typeof pr.catch === 'function') pr.catch(function() {});
                }
              } catch (e) {}
            }
          }
        } catch (e) {}
      }, false);

      document.addEventListener('pause', function(ev) {
        try {
          var target = ev && ev.target;
          if (target && target.tagName === 'VIDEO' && !window.__idytUserPaused) {
            setTimeout(function() {
              try {
                if (!window.__idytUserPaused && target.paused) {
                  var p = target.play();
                  if (p && typeof p.catch === 'function') p.catch(function() {});
                }
              } catch (e) {}
            }, 0);
          }
        } catch (e) {}
      }, true);

      window.__idytEnsurePlay = function() {
        try {
          if (window.__idytUserPaused) return;
          var vids = document.querySelectorAll('video');
          for (var i = 0; i < vids.length; i++) {
            var v = vids[i];
            if (v && v.paused) {
              var p = v.play();
              if (p && typeof p.catch === 'function') p.catch(function() {});
            }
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

  private func setupObserversAndRemoteCommands() {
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
      selector: #selector(handleAudioInterruption(_:)),
      name: AVAudioSession.interruptionNotification,
      object: AVAudioSession.sharedInstance()
    )
    setupRemoteCommands()
  }

  private func cleanupResources() {
    if isCleanedUp { return }
    isCleanedUp = true
    NotificationCenter.default.removeObserver(self)
    for item in remoteTargets {
      item.command.removeTarget(item.token)
    }
    remoteTargets.removeAll()
    webView?.configuration.userContentController.removeScriptMessageHandler(forName: "idyt")
    webView?.stopLoading()
  }

  private func activateAudioSession() {
    let session = AVAudioSession.sharedInstance()
    do {
      try session.setCategory(.playback, mode: .default, options: [])
      try session.setActive(true)
    } catch {
      try? session.setCategory(.playback)
      try? session.setActive(true)
    }
  }

  @objc private func handleDidEnterBackground() {
    guard !userPaused, !loadedVideoId.isEmpty else { return }
    activateAudioSession()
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
          self.activateAudioSession()
          self.ensurePlaybackJS()
        }
      }
    }
  }

  private func ensurePlaybackJS() {
    let js = """
    try {
      window.__idytUserPaused = false;
      if (typeof window.__idytEnsurePlay === 'function') window.__idytEnsurePlay();
      if (window.idytCmd) window.idytCmd('play');
      var vids = document.querySelectorAll('video');
      for (var i = 0; i < vids.length; i++) {
        if (vids[i] && vids[i].paused) {
          var p = vids[i].play();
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
      instantEvent = ["type": "state", "state": "paused"]
    } else if safeCmd == "play" {
      userPaused = false
      isPlayingNow = true
      activateAudioSession()
      instantEvent = ["type": "state", "state": "playing"]
    } else if safeCmd.hasPrefix("seek:"), let t = Double(safeCmd.dropFirst(5)), t.isFinite {
      let clamped = durationSec > 0 ? max(0, min(durationSec, t)) : max(0, t)
      currentTimeSec = clamped
      instantEvent = ["type": "progress", "currentTime": clamped, "duration": durationSec]
    }
    updateNowPlayingInfo()
    if let ev = instantEvent {
      DispatchQueue.main.async { [weak self] in
        self?.onYTEvent?(ev)
      }
    }

    let pauseVal: String? = (safeCmd == "pause" || safeCmd == "stop") ? "true" : (safeCmd == "play" ? "false" : nil)
    let flagJS: String
    if let pv = pauseVal {
      flagJS = "window.__idytUserPaused=\(pv);(function(){var ifs=document.querySelectorAll('iframe');for(var i=0;i<ifs.length;i++){try{ifs[i].contentWindow&&ifs[i].contentWindow.postMessage({__idyt:'userPaused',value:\(pv)},'*');}catch(e){}}})();"
    } else {
      flagJS = ""
    }
    let js = "\(flagJS)if(window.idytCmd)window.idytCmd('\(safeCmd)');"
    DispatchQueue.main.async { [weak self] in
      self?.webView?.evaluateJavaScript(js, completionHandler: nil)
    }
  }

  private func setupRemoteCommands() {
    for item in remoteTargets {
      item.command.removeTarget(item.token)
    }
    remoteTargets.removeAll()

    let cc = MPRemoteCommandCenter.shared()

    cc.playCommand.isEnabled = true
    let playTok = cc.playCommand.addTarget { [weak self] _ in
      guard let self = self else { return .commandFailed }
      DispatchQueue.main.async {
        self.executePlayerCommand("play")
      }
      return .success
    }
    remoteTargets.append((cc.playCommand, playTok))

    cc.pauseCommand.isEnabled = true
    let pauseTok = cc.pauseCommand.addTarget { [weak self] _ in
      guard let self = self else { return .commandFailed }
      DispatchQueue.main.async {
        self.executePlayerCommand("pause")
      }
      return .success
    }
    remoteTargets.append((cc.pauseCommand, pauseTok))

    cc.togglePlayPauseCommand.isEnabled = true
    let toggleTok = cc.togglePlayPauseCommand.addTarget { [weak self] _ in
      guard let self = self else { return .commandFailed }
      DispatchQueue.main.async {
        self.executePlayerCommand(self.isPlayingNow ? "pause" : "play")
      }
      return .success
    }
    remoteTargets.append((cc.togglePlayPauseCommand, toggleTok))

    cc.nextTrackCommand.isEnabled = true
    let nextTok = cc.nextTrackCommand.addTarget { [weak self] _ in
      guard let self = self else { return .commandFailed }
      DispatchQueue.main.async {
        self.onYTEvent?(["type": "remote", "command": "next"])
      }
      return .success
    }
    remoteTargets.append((cc.nextTrackCommand, nextTok))

    cc.previousTrackCommand.isEnabled = true
    let prevTok = cc.previousTrackCommand.addTarget { [weak self] _ in
      guard let self = self else { return .commandFailed }
      DispatchQueue.main.async {
        self.onYTEvent?(["type": "remote", "command": "prev"])
      }
      return .success
    }
    remoteTargets.append((cc.previousTrackCommand, prevTok))

    cc.skipForwardCommand.isEnabled = true
    cc.skipForwardCommand.preferredIntervals = [10]
    let skipFwdTok = cc.skipForwardCommand.addTarget { [weak self] event in
      guard let self = self else { return .commandFailed }
      let step = (event as? MPSkipIntervalCommandEvent)?.interval ?? 10
      DispatchQueue.main.async {
        let target = self.durationSec > 0 ? min(self.durationSec, self.currentTimeSec + step) : (self.currentTimeSec + step)
        self.executePlayerCommand(String(format: "seek:%.2f", max(0, target)))
      }
      return .success
    }
    remoteTargets.append((cc.skipForwardCommand, skipFwdTok))

    cc.skipBackwardCommand.isEnabled = true
    cc.skipBackwardCommand.preferredIntervals = [10]
    let skipBackTok = cc.skipBackwardCommand.addTarget { [weak self] event in
      guard let self = self else { return .commandFailed }
      let step = (event as? MPSkipIntervalCommandEvent)?.interval ?? 10
      DispatchQueue.main.async {
        let target = max(0, self.currentTimeSec - step)
        self.executePlayerCommand(String(format: "seek:%.2f", target))
      }
      return .success
    }
    remoteTargets.append((cc.skipBackwardCommand, skipBackTok))

    cc.changePlaybackPositionCommand.isEnabled = true
    let seekTok = cc.changePlaybackPositionCommand.addTarget { [weak self] event in
      guard let self = self, let posEvent = event as? MPChangePlaybackPositionCommandEvent else {
        return .commandFailed
      }
      DispatchQueue.main.async {
        self.executePlayerCommand(String(format: "seek:%.2f", posEvent.positionTime))
      }
      return .success
    }
    remoteTargets.append((cc.changePlaybackPositionCommand, seekTok))
  }

  private func updateNowPlayingInfo() {
    guard !loadedVideoId.isEmpty else { return }
    var info: [String: Any] = [
      MPMediaItemPropertyTitle: (trackTitle?.isEmpty == false ? trackTitle! : "iD Music"),
      MPMediaItemPropertyArtist: (trackArtist?.isEmpty == false ? trackArtist! : "YouTube Music"),
      MPNowPlayingInfoPropertyElapsedPlaybackTime: currentTimeSec,
      MPNowPlayingInfoPropertyPlaybackRate: isPlayingNow ? 1.0 : 0.0
    ]
    if durationSec > 0 {
      info[MPMediaItemPropertyPlaybackDuration] = durationSec
    }
    if let img = cachedArtwork {
      info[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: img.size) { _ in img }
    }
    MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    MPNowPlayingInfoCenter.default().playbackState = isPlayingNow ? .playing : .paused
  }

  private func fetchArtworkIfNeeded(_ urlStr: String) {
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
        guard self.cachedArtworkURL == urlStr else { return }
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

  private func loadOfficialIFramePlayer(videoId vid: String) {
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
          onReady:function(e){post({type:'ready'});try{window.__idytUserPaused=false;e.target.playVideo();}catch(err){}startTick();},
          onStateChange:function(e){
            var s='unknown';
            if(e.data===1)s='playing';
            else if(e.data===2)s='paused';
            else if(e.data===3)s='buffering';
            else if(e.data===0)s='ended';
            post({type:'state',state:s});
          },
          onError:function(e){post({type:'error',code:e.data||0});}
        }
      });
    }
    function startTick(){
      if(timer)clearInterval(timer);
      timer=setInterval(function(){
        if(!player||typeof player.getCurrentTime!=='function')return;
        var c=player.getCurrentTime()||0;
        var d=player.getDuration()||0;
        post({type:'progress',currentTime:c,duration:d});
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
        var t=parseFloat(cmd.slice(5));if(isFinite(t))player.seekTo(t,true);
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
      if type == "progress" {
        if let c = body["currentTime"] as? Double, c.isFinite { currentTimeSec = c }
        if let d = body["duration"] as? Double, d.isFinite, d > 0 { durationSec = d }
      } else if type == "state", let st = body["state"] as? String {
        if st == "playing" {
          isPlayingNow = true
          updateNowPlayingInfo()
        } else if st == "paused" {
          if !userPaused && UIApplication.shared.applicationState != .active {
            // Auto-resume if system/WebView paused while backgrounded and user did not pause
            ensurePlaybackJS()
          } else {
            isPlayingNow = false
            updateNowPlayingInfo()
          }
        } else if st == "ended" {
          isPlayingNow = false
          updateNowPlayingInfo()
        }
      }
    }
    onYTEvent?(body)
  }
}
