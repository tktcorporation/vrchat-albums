using System;
using System.Runtime.InteropServices;
using System.Threading;

/// 本物のマウスとキーボードで Windows のウィンドウを操作する。座標は物理ピクセル。
/// Playwright のクリックは画面の中に直接届き、OS がどこを「窓を動かす場所」と見ているかを通らない。
public static class WinMouse
{
    [StructLayout(LayoutKind.Sequential)]
    struct Point { public int X, Y; }

    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern void mouse_event(uint flags, int x, int y, uint data, UIntPtr extra);
    [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, System.Text.StringBuilder name, int size);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint flags);
    [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr w, IntPtr l, uint flags, uint timeout, out IntPtr result);
    [DllImport("user32.dll")] static extern int GetDisplayConfigBufferSizes(uint flags, out uint paths, out uint modes);
    [DllImport("user32.dll")] static extern int QueryDisplayConfig(uint flags, ref uint pathCount, byte[] paths, ref uint modeCount, byte[] modes, IntPtr topology);
    [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(byte[] packet);
    [DllImport("user32.dll")] static extern int DisplayConfigSetDeviceInfo(byte[] packet);

    static void PerMonitorDpi() { SetThreadDpiAwarenessContext(new IntPtr(-4)); }

    /// その点を OS が何と見ているか（WM_NCHITTEST）。1 は画面の中身、2 は窓を動かす場所。ほかのアプリの窓に隠れていれば失敗する
    public static int HitTest(int x, int y)
    {
        PerMonitorDpi();
        Point point; point.X = x; point.Y = y;
        IntPtr result;
        IntPtr window = GetAncestor(WindowFromPoint(point), 2);
        var name = new System.Text.StringBuilder(256);
        GetClassName(window, name, 256);
        if (!name.ToString().StartsWith("Chrome_WidgetWin")) throw new Exception("covered by " + name);
        SendMessageTimeout(window, 0x84, IntPtr.Zero, new IntPtr((y << 16) | (x & 0xffff)), 2, 3000, out result);
        return result.ToInt32();
    }

    public static void Click(int x, int y)
    {
        PerMonitorDpi();
        for (int i = 10; i >= 0; i--) { SetCursorPos(x - i * 3, y + i * 2); Thread.Sleep(15); }
        Thread.Sleep(200);
        mouse_event(2, 0, 0, 0, UIntPtr.Zero);
        Thread.Sleep(60);
        mouse_event(4, 0, 0, 0, UIntPtr.Zero);
    }

    static void Key(byte key, uint flags) { keybd_event(key, 0, flags, UIntPtr.Zero); }

    /// Windows キーと同時に押して、画面の端へ寄せる。続けて出る「隣に並べる窓」の一覧は Esc で閉じる
    public static void Snap(byte arrow)
    {
        Key(0x5B, 1); Key(arrow, 1); Key(arrow, 3); Key(0x5B, 3);
        Thread.Sleep(1200);
        Key(0x1B, 0); Key(0x1B, 2);
    }

    /// 主画面の拡大率。step は 100% から数えた段で、1 が 125%。設定アプリが使う、公開されていない種類の要求を送る
    public static int SetScale(int step)
    {
        uint paths, modes;
        GetDisplayConfigBufferSizes(2, out paths, out modes);
        byte[] path = new byte[paths * 72], mode = new byte[modes * 64], get = new byte[32], set = new byte[24];
        QueryDisplayConfig(2, ref paths, path, ref modes, mode, IntPtr.Zero);
        BitConverter.GetBytes(-3).CopyTo(get, 0);
        BitConverter.GetBytes(32).CopyTo(get, 4);
        Array.Copy(path, 0, get, 8, 12);
        DisplayConfigGetDeviceInfo(get);
        BitConverter.GetBytes(-4).CopyTo(set, 0);
        BitConverter.GetBytes(24).CopyTo(set, 4);
        Array.Copy(path, 0, set, 8, 12);
        BitConverter.GetBytes(BitConverter.ToInt32(get, 20) + step).CopyTo(set, 20);
        return DisplayConfigSetDeviceInfo(set);
    }
}
