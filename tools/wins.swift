// Prints the on-screen windows of one process: id layer x y width height. Used by screenshots.mjs.
import CoreGraphics
import Foundation
let pid = Int(CommandLine.arguments[1])!
for w in CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as! [[String: Any]] {
  guard (w["kCGWindowOwnerPID"] as? Int) == pid, let b = w["kCGWindowBounds"] as? [String: Any], (b["Height"] as? Double ?? 0) > 100 else { continue }
  print(w["kCGWindowNumber"]!, w["kCGWindowLayer"]!, Int(b["X"] as! Double), Int(b["Y"] as! Double), Int(b["Width"] as! Double), Int(b["Height"] as! Double))
}
