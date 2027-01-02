import Foundation
import UIKit

/// Native UIKit UITabBar wrapper for iOS 26 / iPadOS 26 Liquid Glass refraction lens.
/// On iOS 26+, we deliberately avoid overriding backgroundImage, shadowImage, barTintColor,
/// UITabBarAppearance backgrounds, or cornerRadius/masksToBounds so UIKit's Metal Liquid Glass
/// engine renders the authentic floating capsule and interactive refraction droplet natively.
@objc(IDLiquidTabBarView)
@objcMembers
final class IDLiquidTabBarView: UIView, UITabBarDelegate {
  private let tabBar = UITabBar(frame: .zero)
  private var lastItemSignature: [String] = []
  private var itemKeys: [String] = []
  private var isSyncingSelection = false

  var onSelectTab: RCTDirectEventBlock?

  var items: NSArray? {
    didSet {
      DispatchQueue.main.async { [weak self] in
        self?.applyItemsIfChanged()
      }
    }
  }

  var selectedIndex: NSInteger = 0 {
    didSet {
      DispatchQueue.main.async { [weak self] in
        self?.syncSelection()
      }
    }
  }

  var isRTL: Bool = false {
    didSet {
      DispatchQueue.main.async { [weak self] in
        guard let self = self else { return }
        let attr: UISemanticContentAttribute = self.isRTL ? .forceRightToLeft : .forceLeftToRight
        self.semanticContentAttribute = attr
        self.tabBar.semanticContentAttribute = attr
        self.setNeedsLayout()
        self.tabBar.setNeedsLayout()
      }
    }
  }

  var accentColor: String? {
    didSet {
      DispatchQueue.main.async { [weak self] in
        self?.applyTint()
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
    isOpaque = false
    clipsToBounds = false
    layer.masksToBounds = false

    tabBar.delegate = self
    tabBar.translatesAutoresizingMaskIntoConstraints = true
    tabBar.isTranslucent = true
    tabBar.itemPositioning = .automatic

    // Strictly do NOT override backgroundImage, shadowImage, barTintColor, or UITabBarAppearance on iOS 26+.
    if #available(iOS 26.0, *) {
      // Leave full default iOS 26 / iPadOS 26 Liquid Glass appearance intact.
    } else {
      let appearance = UITabBarAppearance()
      appearance.configureWithDefaultBackground()
      tabBar.standardAppearance = appearance
      if #available(iOS 15.0, *) {
        tabBar.scrollEdgeAppearance = appearance
      }
    }

    addSubview(tabBar)
    applyTint()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    let attr: UISemanticContentAttribute = isRTL ? .forceRightToLeft : .forceLeftToRight
    semanticContentAttribute = attr
    tabBar.semanticContentAttribute = attr
    setNeedsLayout()
    syncSelection()
  }

  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    guard !isHidden, alpha > 0.01, isUserInteractionEnabled else { return nil }
    let localPoint = tabBar.convert(point, from: self)
    guard tabBar.bounds.contains(localPoint) else {
      // Pass through touches outside the actual floating UITabBar capsule
      return nil
    }
    return tabBar.hitTest(localPoint, with: event)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    guard bounds.width > 0 else { return }

    let fitted = tabBar.sizeThatFits(CGSize(width: bounds.width, height: CGFloat.greatestFiniteMagnitude))
    let bottomInset = safeAreaInsets.bottom
    let minNaturalHeight: CGFloat = 49.0 + bottomInset
    let targetHeight = max(fitted.height, minNaturalHeight)
    let y = bounds.height - targetHeight
    let targetFrame = CGRect(x: 0, y: max(0, y), width: bounds.width, height: min(targetHeight, bounds.height))
    if !tabBar.frame.equalTo(targetFrame) {
      tabBar.frame = targetFrame
    }
  }

  private func applyTint() {
    guard let hex = accentColor?.trimmingCharacters(in: .whitespacesAndNewlines), !hex.isEmpty else {
      tabBar.tintColor = nil
      return
    }
    tabBar.tintColor = Self.colorFromHex(hex)
  }

  private func defaultSymbolName(for key: String, index: Int) -> String {
    switch key {
    case "home": return "house.fill"
    case "browse", "videos": return "play.rectangle.fill"
    case "library": return "music.note.list"
    case "search": return "magnifyingglass"
    default:
      switch index {
      case 0: return "house.fill"
      case 1: return "play.rectangle.fill"
      case 2: return "music.note.list"
      default: return "magnifyingglass"
      }
    }
  }

  private func applyItemsIfChanged() {
    guard let rawArray = items else {
      if !lastItemSignature.isEmpty {
        lastItemSignature = []
        itemKeys = []
        tabBar.setItems([], animated: false)
      }
      return
    }

    var signatures: [String] = []
    var parsed: [(key: String, title: String, symbol: String, selectedSymbol: String)] = []

    for idx in 0..<rawArray.count {
      guard let dict = rawArray[idx] as? NSDictionary else { continue }
      let key = (dict["key"] as? String) ?? "\(idx)"
      let title = (dict["title"] as? String) ?? ""
      let fallbackSym = defaultSymbolName(for: key, index: idx)
      let rawSym = (dict["sfSymbol"] as? String) ?? (dict["icon"] as? String) ?? ""
      let symbol = rawSym.isEmpty ? fallbackSym : rawSym
      let rawSel = (dict["selectedSfSymbol"] as? String) ?? ""
      let selectedSymbol = rawSel.isEmpty ? symbol : rawSel
      signatures.append("\(key)|\(title)|\(symbol)|\(selectedSymbol)")
      parsed.append((key: key, title: title, symbol: symbol, selectedSymbol: selectedSymbol))
    }

    // Items diffing: NEVER call setItems if nothing changed, otherwise ongoing Liquid Glass drag lens breaks!
    if signatures == lastItemSignature {
      syncSelection()
      return
    }

    lastItemSignature = signatures
    itemKeys = parsed.map { $0.key }

    var uiItems: [UITabBarItem] = []
    for (idx, entry) in parsed.enumerated() {
      let img = UIImage(systemName: entry.symbol)
      let selImg = UIImage(systemName: entry.selectedSymbol) ?? img
      let item = UITabBarItem(title: entry.title, image: img, selectedImage: selImg)
      item.tag = idx
      uiItems.append(item)
    }

    isSyncingSelection = true
    tabBar.setItems(uiItems, animated: false)
    isSyncingSelection = false
    syncSelection()
    setNeedsLayout()
  }

  private func syncSelection() {
    guard let currentItems = tabBar.items, !currentItems.isEmpty else { return }
    let clamped = max(0, min(selectedIndex, currentItems.count - 1))
    let target = currentItems[clamped]
    if tabBar.selectedItem !== target {
      isSyncingSelection = true
      tabBar.selectedItem = target
      isSyncingSelection = false
    }
  }

  func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
    if isSyncingSelection { return }
    let idx = item.tag
    let key = (idx >= 0 && idx < itemKeys.count) ? itemKeys[idx] : ""
    onSelectTab?(["index": idx, "key": key])
  }

  private static func colorFromHex(_ hex: String) -> UIColor? {
    var clean = hex.trimmingCharacters(in: .whitespacesAndNewlines)
    if clean.hasPrefix("#") {
      clean.removeFirst()
    }
    guard clean.count == 6, let value = UInt64(clean, radix: 16) else {
      return nil
    }
    let r = CGFloat((value >> 16) & 0xFF) / 255.0
    let g = CGFloat((value >> 8) & 0xFF) / 255.0
    let b = CGFloat(value & 0xFF) / 255.0
    return UIColor(red: r, green: g, blue: b, alpha: 1.0)
  }
}
