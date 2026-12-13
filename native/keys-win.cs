// Dictation keys for Windows (desktop/dictation.js): tells the app when the
// dictation key is pressed and let go, anywhere on the computer, and types
// the paste shortcut into the app the person is writing in.
//
// Built by scripts/build-keys-win.mjs with the C# compiler that comes with
// Windows (.NET Framework 4), into build/keys-win.exe.
//
// Lines out (stdout): "ready", "down", "up", "other" (another key while the
// dictation key is held: the person meant a shortcut such as Ctrl+Win+D),
// "esc", "error <text>".
// Lines in (stdin): "combo <ctrl+win|right-alt|right-ctrl>", "paste",
// "esc on" / "esc off" (report Esc while dictating), "quit".
//
// It only watches the keys of the chosen combination and Esc; it never
// records, keeps or sends what is typed.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

static class MifratKeys
{
    const int WH_KEYBOARD_LL = 13;
    const int WM_KEYDOWN = 0x0100, WM_KEYUP = 0x0101, WM_SYSKEYDOWN = 0x0104, WM_SYSKEYUP = 0x0105;
    const uint LLKHF_INJECTED = 0x10;
    const int VK_LCONTROL = 0xA2, VK_RCONTROL = 0xA3, VK_LWIN = 0x5B, VK_RWIN = 0x5C,
        VK_RMENU = 0xA5, VK_LMENU = 0xA4, VK_LSHIFT = 0xA0, VK_RSHIFT = 0xA1, VK_ESCAPE = 0x1B,
        VK_CONTROL = 0x11, VK_V = 0x56;
    // An unassigned key: tapped before Win is let go, so Windows does not
    // open the Start menu for a Win press that was really dictation.
    const ushort VK_MASK = 0xE8;
    const uint KEYEVENTF_KEYUP = 0x2;
    const uint INPUT_KEYBOARD = 1;
    const uint WM_APP_PASTE = 0x8001;

    [StructLayout(LayoutKind.Sequential)]
    struct KBDLLHOOKSTRUCT { public uint vkCode, scanCode, flags, time; public IntPtr extra; }

    [StructLayout(LayoutKind.Sequential)]
    struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr extra; }

    [StructLayout(LayoutKind.Explicit, Size = 40)]
    struct INPUT { [FieldOffset(0)] public uint type; [FieldOffset(8)] public KEYBDINPUT ki; }

    [StructLayout(LayoutKind.Sequential)]
    struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam, lParam; public uint time; public int x, y; }

    delegate IntPtr HookProc(int code, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll", SetLastError = true)]
    static extern IntPtr SetWindowsHookEx(int id, HookProc proc, IntPtr mod, uint thread);
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] static extern int GetMessage(out MSG msg, IntPtr hwnd, uint min, uint max);
    [DllImport("user32.dll")] static extern bool PostThreadMessage(uint thread, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern uint SendInput(uint count, INPUT[] inputs, int size);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string name);

    static HookProc proc = Hook;
    static string combo = "ctrl+win";
    static bool lctrl, rctrl, lwin, rwin, ralt, ctrl, win;
    static bool active;     // the combination is held and was reported "down"
    static bool used;       // dictation used the Win key: mask its release
    static bool escOn;
    static uint mainThread;
    static readonly object outLock = new object();

    static void Say(string line)
    {
        lock (outLock)
        {
            Console.Out.WriteLine(line);
            Console.Out.Flush();
        }
    }

    static bool Held()
    {
        switch (combo)
        {
            case "right-alt": return ralt;
            case "right-ctrl": return rctrl;
            default: return ctrl && win;
        }
    }

    static bool InCombo(int vk)
    {
        switch (combo)
        {
            case "right-alt": return vk == VK_RMENU;
            case "right-ctrl": return vk == VK_RCONTROL;
            default: return vk == VK_LCONTROL || vk == VK_RCONTROL || vk == VK_LWIN || vk == VK_RWIN;
        }
    }

    static void Tap(ushort vk)
    {
        var inputs = new INPUT[2];
        inputs[0].type = INPUT_KEYBOARD; inputs[0].ki.wVk = vk; inputs[0].ki.extra = (IntPtr)0x4D4B;
        inputs[1].type = INPUT_KEYBOARD; inputs[1].ki.wVk = vk; inputs[1].ki.dwFlags = KEYEVENTF_KEYUP; inputs[1].ki.extra = (IntPtr)0x4D4B;
        SendInput(2, inputs, Marshal.SizeOf(typeof(INPUT)));
    }

    static IntPtr Hook(int code, IntPtr wParam, IntPtr lParam)
    {
        if (code >= 0)
        {
            var info = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(KBDLLHOOKSTRUCT));
            int msg = (int)wParam;
            bool down = msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN;
            bool up = msg == WM_KEYUP || msg == WM_SYSKEYUP;
            int vk = (int)info.vkCode;
#if ALLOW_INJECTED
            // Test builds only: simulated key presses count too.
            bool real = info.vkCode != VK_MASK && info.extra != (IntPtr)0x4D4B;
#else
            bool real = (info.flags & LLKHF_INJECTED) == 0;
#endif
            if (real && (down || up))
            {
                switch (vk)
                {
                    case VK_LCONTROL: lctrl = down; break;
                    case VK_RCONTROL: rctrl = down; break;
                    case VK_LWIN: lwin = down; break;
                    case VK_RWIN: rwin = down; break;
                    case VK_RMENU: ralt = down; break;
                }
                ctrl = lctrl || rctrl;
                win = lwin || rwin;
                if (vk == VK_ESCAPE && down && escOn) Say("esc");

                if (InCombo(vk))
                {
                    bool held = Held();
                    if (held && !active)
                    {
                        active = true;
                        used = combo == "ctrl+win";
                        Say("down");
                    }
                    else if (!held && active)
                    {
                        active = false;
                        Say("up");
                    }
                    // Win let go after a dictation: tap the mask key first so
                    // the Start menu stays closed.
                    // The real key-up is held back and sent again after the
                    // mask key, in that order.
                    if (up && (vk == VK_LWIN || vk == VK_RWIN) && used)
                    {
                        if (!win) used = false;
                        var inputs = new INPUT[3];
                        for (int i = 0; i < 3; i++) { inputs[i].type = INPUT_KEYBOARD; inputs[i].ki.extra = (IntPtr)0x4D4B; }
                        inputs[0].ki.wVk = VK_MASK;
                        inputs[1].ki.wVk = VK_MASK; inputs[1].ki.dwFlags = KEYEVENTF_KEYUP;
                        inputs[2].ki.wVk = (ushort)vk; inputs[2].ki.dwFlags = KEYEVENTF_KEYUP;
                        SendInput(3, inputs, Marshal.SizeOf(typeof(INPUT)));
                        return (IntPtr)1;
                    }
                }
                else if (down && active && vk != VK_ESCAPE && vk != VK_LSHIFT && vk != VK_RSHIFT && vk != VK_LMENU)
                {
                    // Ctrl+Win+D and the like: a shortcut, not dictation.
                    Say("other");
                }
            }
        }
        return CallNextHookEx(IntPtr.Zero, code, wParam, lParam);
    }

    static void Paste()
    {
        // Let go of anything still held (Win+V would open the clipboard history).
        int[] held = { VK_LWIN, VK_RWIN, VK_RMENU, VK_LMENU };
        foreach (var vk in held)
            if ((GetAsyncKeyState(vk) & 0x8000) != 0)
            {
                var release = new INPUT[1];
                release[0].type = INPUT_KEYBOARD; release[0].ki.wVk = (ushort)vk; release[0].ki.dwFlags = KEYEVENTF_KEYUP; release[0].ki.extra = (IntPtr)0x4D4B;
                if (vk == VK_LWIN || vk == VK_RWIN) Tap(VK_MASK);
                SendInput(1, release, Marshal.SizeOf(typeof(INPUT)));
            }
        var inputs = new INPUT[4];
        for (int i = 0; i < 4; i++) { inputs[i].type = INPUT_KEYBOARD; inputs[i].ki.extra = (IntPtr)0x4D4B; }
        inputs[0].ki.wVk = VK_CONTROL;
        inputs[1].ki.wVk = VK_V;
        inputs[2].ki.wVk = VK_V; inputs[2].ki.dwFlags = KEYEVENTF_KEYUP;
        inputs[3].ki.wVk = VK_CONTROL; inputs[3].ki.dwFlags = KEYEVENTF_KEYUP;
        SendInput(4, inputs, Marshal.SizeOf(typeof(INPUT)));
        Say("pasted");
    }

    static void ReadCommands()
    {
        string line;
        while ((line = Console.In.ReadLine()) != null)
        {
            line = line.Trim();
            if (line == "quit") break;
            if (line == "paste") PostThreadMessage(mainThread, WM_APP_PASTE, IntPtr.Zero, IntPtr.Zero);
            else if (line == "esc on") escOn = true;
            else if (line == "esc off") escOn = false;
            else if (line.StartsWith("combo "))
            {
                var next = line.Substring(6).Trim();
                if (next == "ctrl+win" || next == "right-alt" || next == "right-ctrl")
                {
                    combo = next;
                    active = false;
                }
            }
        }
        // The app is gone (stdin closed): so is this helper.
        Environment.Exit(0);
    }

    [STAThread]
    static int Main(string[] args)
    {
        if (args.Length > 0 && (args[0] == "ctrl+win" || args[0] == "right-alt" || args[0] == "right-ctrl"))
            combo = args[0];
        mainThread = GetCurrentThreadId();
        var hook = SetWindowsHookEx(WH_KEYBOARD_LL, proc, GetModuleHandle(Process.GetCurrentProcess().MainModule.ModuleName), 0);
        if (hook == IntPtr.Zero)
        {
            Say("error hook " + Marshal.GetLastWin32Error());
            return 1;
        }
        new Thread(ReadCommands) { IsBackground = true }.Start();
        Say("ready");
        MSG msg;
        while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0)
        {
            if (msg.message == WM_APP_PASTE) Paste();
        }
        return 0;
    }
}
