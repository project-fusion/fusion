// Prints the window number of the spike's window, for `screencapture -l`.
import CoreGraphics
let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as! [[String: Any]]
for window in list where (window[kCGWindowOwnerName as String] as? String ?? "").contains("spike") {
    if let number = window[kCGWindowNumber as String] { print(number); break }
}
