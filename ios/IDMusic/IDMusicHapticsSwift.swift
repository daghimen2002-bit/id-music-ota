import Foundation
import UIKit
import CoreHaptics
import AVFoundation

/// CoreHaptics rhythmic engine synced with music playback (foreground + background best-effort).
/// Every call is wrapped in do/catch so iOS background restrictions never crash the app.
@objc(IDMusicHaptics)
@objcMembers
final class IDMusicHaptics: NSObject {
  static let shared = IDMusicHaptics()

  static func requiresMainQueueSetup() -> Bool { return false }

  private let queue = DispatchQueue(label: "com.idaghamin.music.haptics")
  private var engine: CHHapticEngine?
  private var patternPlayer: CHHapticAdvancedPatternPlayer?
  private var observersInstalled = false

  private var supportsHaptics: Bool {
    return CHHapticEngine.capabilitiesForHardware().supportsHaptics
  }

  // MARK: Engine lifecycle

  private func ensureEngine() -> CHHapticEngine? {
    guard supportsHaptics else { return nil }
    if let e = engine { return e }
    do {
      let session = AVAudioSession.sharedInstance()
      let e = try CHHapticEngine(audioSession: session)
      e.isAutoShutdownEnabled = false
      e.playsHapticsOnly = true
      e.resetHandler = { [weak self] in
        self?.queue.async {
          self?.patternPlayer = nil
          do { try self?.engine?.start() } catch { NSLog("[IDMusicHaptics] reset restart failed: \(error)") }
        }
      }
      e.stoppedHandler = { [weak self] reason in
        NSLog("[IDMusicHaptics] engine stopped: \(reason.rawValue)")
        self?.queue.asyncAfter(deadline: .now() + 0.25) {
          do { try self?.engine?.start() } catch { NSLog("[IDMusicHaptics] stopped restart failed: \(error)") }
        }
      }
      try e.start()
      engine = e
      installObservers()
      return e
    } catch {
      NSLog("[IDMusicHaptics] engine init failed: \(error)")
      engine = nil
      return nil
    }
  }

  private func installObservers() {
    guard !observersInstalled else { return }
    observersInstalled = true
    let nc = NotificationCenter.default
    nc.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: nil) { [weak self] _ in
      self?.queue.async { do { try self?.engine?.start() } catch {} }
    }
    nc.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: nil) { [weak self] _ in
      // Attempt to keep running alongside the active .playback audio session.
      self?.queue.async { do { try self?.engine?.start() } catch {} }
    }
  }

  private func clamp(_ v: Double) -> Float { return Float(max(0.0, min(1.0, v))) }

  // MARK: Bridge API

  func prepare(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else {
      resolve(false)
      return
    }
    queue.async { resolve(self.ensureEngine() != nil) }
  }

  func isSupported(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    resolve(CHHapticEngine.capabilitiesForHardware().supportsHaptics)
  }

  /// Single transient beat pulse.
  func playBeat(_ intensity: Double, sharpness: Double) {
    guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else { return }
    queue.async {
      guard let e = self.ensureEngine() else { return }
      do {
        let ev = CHHapticEvent(
          eventType: .hapticTransient,
          parameters: [
            CHHapticEventParameter(parameterID: .hapticIntensity, value: self.clamp(intensity)),
            CHHapticEventParameter(parameterID: .hapticSharpness, value: self.clamp(sharpness)),
          ],
          relativeTime: 0)
        let pattern = try CHHapticPattern(events: [ev], parameters: [])
        try e.makePlayer(with: pattern).start(atTime: CHHapticTimeImmediate)
      } catch {
        NSLog("[IDMusicHaptics] playBeat failed: \(error)")
      }
    }
  }

  /// Rhythmic pattern at a given BPM (downbeat accented every 4 beats) for durationSec seconds.
  func playRhythm(_ bpm: Double, durationSec: Double, intensity: Double, sharpness: Double) {
    guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else { return }
    queue.async {
      guard let e = self.ensureEngine() else { return }
      do {
        try self.patternPlayer?.stop(atTime: CHHapticTimeImmediate)
        let safeBpm = max(40.0, min(220.0, bpm))
        let interval = 60.0 / safeBpm
        let total = max(0.5, min(60.0, durationSec))
        var events: [CHHapticEvent] = []
        var t = 0.0
        var i = 0
        while t < total {
          let accent = (i % 4 == 0)
          events.append(CHHapticEvent(
            eventType: .hapticTransient,
            parameters: [
              CHHapticEventParameter(parameterID: .hapticIntensity, value: self.clamp(accent ? intensity : intensity * 0.6)),
              CHHapticEventParameter(parameterID: .hapticSharpness, value: self.clamp(accent ? sharpness : sharpness * 0.8)),
            ],
            relativeTime: t))
          t += interval
          i += 1
        }
        let pattern = try CHHapticPattern(events: events, parameters: [])
        let player = try e.makeAdvancedPlayer(with: pattern)
        self.patternPlayer = player
        try player.start(atTime: CHHapticTimeImmediate)
      } catch {
        NSLog("[IDMusicHaptics] playRhythm failed: \(error)")
      }
    }
  }

  /// Continuous textured rumble (e.g. bass swell).
  func playContinuous(_ intensity: Double, sharpness: Double, durationSec: Double) {
    guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else { return }
    queue.async {
      guard let e = self.ensureEngine() else { return }
      do {
        let ev = CHHapticEvent(
          eventType: .hapticContinuous,
          parameters: [
            CHHapticEventParameter(parameterID: .hapticIntensity, value: self.clamp(intensity)),
            CHHapticEventParameter(parameterID: .hapticSharpness, value: self.clamp(sharpness)),
          ],
          relativeTime: 0,
          duration: max(0.05, min(30.0, durationSec)))
        let pattern = try CHHapticPattern(events: [ev], parameters: [])
        try e.makePlayer(with: pattern).start(atTime: CHHapticTimeImmediate)
      } catch {
        NSLog("[IDMusicHaptics] playContinuous failed: \(error)")
      }
    }
  }

  func stop() {
    guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else { return }
    queue.async {
      do { try self.patternPlayer?.stop(atTime: CHHapticTimeImmediate) } catch {}
      self.patternPlayer = nil
    }
  }
}
