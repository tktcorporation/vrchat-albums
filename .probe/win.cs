using System;
using System.Threading;
using System.Runtime.InteropServices;
public static class P {
  [StructLayout(LayoutKind.Sequential)] public struct PT { public int x, y; }
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);
  [DllImport("user32.dll")] static extern void keybd_event(byte a, byte b, uint c, UIntPtr d);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(PT p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, IntPtr l, uint f, uint t, out IntPtr r);
  [DllImport("user32.dll")] static extern int GetDisplayConfigBufferSizes(uint f, out uint p, out uint m);
  [DllImport("user32.dll")] static extern int QueryDisplayConfig(uint f, ref uint np, byte[] p, ref uint nm, byte[] m, IntPtr t);
  [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(byte[] b);
  [DllImport("user32.dll")] static extern int DisplayConfigSetDeviceInfo(byte[] b);
  public static void Aware() { SetThreadDpiAwarenessContext(new IntPtr(-4)); }
  public static int Hit(int x, int y) {
    SetThreadDpiAwarenessContext(new IntPtr(-4));
    PT p; p.x = x; p.y = y; IntPtr r;
    IntPtr h = GetAncestor(WindowFromPoint(p), 2);
    if (SendMessageTimeout(h, 0x84, IntPtr.Zero, new IntPtr((y << 16) | (x & 0xffff)), 2, 2000, out r) == IntPtr.Zero) return -99;
    return r.ToInt32();
  }
  public static void Click(int x, int y) {
    SetThreadDpiAwarenessContext(new IntPtr(-4));
    for (int i = 12; i >= 0; i--) { SetCursorPos(x - i * 3, y + i * 2); Thread.Sleep(15); }
    Thread.Sleep(250);
    mouse_event(2, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(70); mouse_event(4, 0, 0, 0, UIntPtr.Zero);
    Thread.Sleep(100);
  }
  public static void Key(byte k) { keybd_event(k, 0, 0, UIntPtr.Zero); keybd_event(k, 0, 2, UIntPtr.Zero); }
  public static void Win(byte k) { keybd_event(0x5B, 0, 1, UIntPtr.Zero); keybd_event(k, 0, 1, UIntPtr.Zero); keybd_event(k, 0, 3, UIntPtr.Zero); keybd_event(0x5B, 0, 3, UIntPtr.Zero); }
  /** 拡大率を 125% にする。index は 100% からの段数 */
  public static string Scale(int index) {
    uint np, nm; GetDisplayConfigBufferSizes(2, out np, out nm);
    byte[] p = new byte[np * 72], m = new byte[nm * 64];
    int q = QueryDisplayConfig(2, ref np, p, ref nm, m, IntPtr.Zero);
    byte[] g = new byte[32];
    BitConverter.GetBytes(-3).CopyTo(g, 0); BitConverter.GetBytes(32).CopyTo(g, 4); Array.Copy(p, 0, g, 8, 12);
    int a = DisplayConfigGetDeviceInfo(g);
    int min = BitConverter.ToInt32(g, 20), cur = BitConverter.ToInt32(g, 24), max = BitConverter.ToInt32(g, 28);
    byte[] s = new byte[24];
    BitConverter.GetBytes(-4).CopyTo(s, 0); BitConverter.GetBytes(24).CopyTo(s, 4); Array.Copy(p, 0, s, 8, 12);
    BitConverter.GetBytes(index + min).CopyTo(s, 20);
    int b = DisplayConfigSetDeviceInfo(s);
    return "query " + q + " get " + a + " min " + min + " cur " + cur + " max " + max + " set " + b;
  }
}
