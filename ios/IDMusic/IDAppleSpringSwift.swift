import Foundation
import UIKit

@objc(IDAppleSpringView)
final class IDAppleSpringView: UIView {
  private var animator: UIViewPropertyAnimator?

  @objc var targetScale: CGFloat = 1.0 {
    didSet {
      animateTo(scale: targetScale)
    }
  }

  @objc var dampingRatio: CGFloat = 0.84
  @objc var durationSec: CGFloat = 0.44

  override init(frame: CGRect) {
    super.init(frame: frame)
    layer.cornerCurve = .continuous
  }

  required init?(coder: NSCoder) {
    super.init(coder: coder)
    layer.cornerCurve = .continuous
  }

  private func animateTo(scale: CGFloat) {
    let clamped = max(0.5, min(1.3, scale))
    animator?.stopAnimation(true)
    let timing = UISpringTimingParameters(
      dampingRatio: max(0.5, min(1.0, dampingRatio)),
      initialVelocity: CGVector(dx: 0.4, dy: 0.4)
    )
    let anim = UIViewPropertyAnimator(duration: max(0.18, TimeInterval(durationSec)), timingParameters: timing)
    anim.addAnimations { [weak self] in
      self?.transform = CGAffineTransform(scaleX: clamped, y: clamped)
    }
    anim.startAnimation()
    animator = anim
  }
}
