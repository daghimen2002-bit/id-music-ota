import Foundation
import UIKit

/// iOS 26 Liquid Glass capsule / sliding refraction lens.
/// - iOS 26 SDK (Swift 6.2+ compiler) + iOS 26 runtime: real UIGlassEffect (interactive for the lens)
///   inside a UIGlassContainerEffect so the lens merges/refracts with neighbouring glass.
/// - Older SDK/runtime: UIVisualEffectView(UIBlurEffect) + vibrancy fallback.
@objc(IDLiquidTabBarView)
@objcMembers
final class IDLiquidTabBarView: UIView {
  private var containerView: UIVisualEffectView!
  private var glassView: UIVisualEffectView!
  private var animator: UIViewPropertyAnimator?

  /// "capsule" (tab bar / mini player) or "lens" (sliding interactive bubble)
  var variant: String = "capsule" { didSet { applyEffect() } }
  var isDarkMode: Bool = true { didSet { applyEffect() } }
  var interactive: Bool = true { didSet { applyEffect() } }
  var glassTint: UIColor? { didSet { applyEffect() } }
  var cornerRadiusValue: CGFloat = -1 { didSet { setNeedsLayout() } }

  /// Lift state (finger down / dragging) animated with Apple spring physics.
  var lifted: Bool = false {
    didSet {
      guard lifted != oldValue else { return }
      animator?.stopAnimation(true)
      let timing = UISpringTimingParameters(dampingRatio: 0.62, initialVelocity: CGVector(dx: 0.6, dy: 0.6))
      let anim = UIViewPropertyAnimator(duration: 0.42, timingParameters: timing)
      let target = lifted
      anim.addAnimations { [weak self] in
        self?.transform = target ? CGAffineTransform(scaleX: 1.14, y: 1.22) : .identity
      }
      anim.startAnimation()
      animator = anim
      if target {
        let g = UIImpactFeedbackGenerator(style: .soft)
        g.impactOccurred()
      }
    }
  }

  override init(frame: CGRect) {
    super.init(frame: frame)
    setup()
  }

  required init?(coder: NSCoder) {
    super.init(coder: coder)
    setup()
  }

  private func setup() {
    backgroundColor = .clear
    isUserInteractionEnabled = false
    containerView = UIVisualEffectView(effect: nil)
    containerView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    containerView.frame = bounds
    addSubview(containerView)
    glassView = UIVisualEffectView(effect: nil)
    glassView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    glassView.frame = containerView.contentView.bounds
    containerView.contentView.addSubview(glassView)
    layer.cornerCurve = .continuous
    applyEffect()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let r = cornerRadiusValue >= 0 ? cornerRadiusValue : bounds.height / 2
    layer.cornerRadius = r
    glassView.layer.cornerRadius = r
    glassView.layer.cornerCurve = .continuous
    glassView.clipsToBounds = true
    containerView.layer.cornerRadius = r
    containerView.layer.cornerCurve = .continuous
  }

  private func applyEffect() {
    guard glassView != nil else { return }
    overrideUserInterfaceStyle = isDarkMode ? .dark : .light
    let isLens = variant == "lens"

#if compiler(>=6.2)
    if #available(iOS 26.0, *) {
      let glass = UIGlassEffect(style: isLens ? .clear : .regular)
      glass.isInteractive = isLens ? interactive : false
      if let t = glassTint { glass.tintColor = t }
      let container = UIGlassContainerEffect()
      container.spacing = 12
      containerView.effect = container
      glassView.effect = glass
      return
    }
#endif
    // Fallback: dynamic system material (adapts to light/dark)
    containerView.effect = nil
    if isLens {
      glassView.effect = UIBlurEffect(style: .systemUltraThinMaterial)
      glassView.backgroundColor = UIColor.white.withAlphaComponent(isDarkMode ? 0.06 : 0.24)
    } else {
      glassView.effect = UIBlurEffect(style: .systemUltraThinMaterial)
      glassView.backgroundColor = .clear
    }
  }
}
