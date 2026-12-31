using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Twig;
using Panel = Twig.Panel;

// Load the production XAML and exercise its controls on the STA without a
// desktop, tray, clipboard, network, installed gateway or real authorization.
class PanelTests
{
    static readonly List<string> calls = new List<string>();
    static Panel panel;
    static Status response;
    static int passed;
    static Status State(string code, bool running, string native, string relay)
    {
        return new Status {
            ok = code == "ready" || code == "running" || code == "service_starting",
            code = code, deviceName = "Studio PC", running = running, canStop = running,
            endpoint = "https://studio.example.test", native = native, relay = relay,
            phoneCount = 1, phoneName = "Mate 70",
            message = "请正常退出 Codex 和托盘图标，服务会自动重新打开它。"
        };
    }
    static Task<Status> Fake(string action)
    {
        calls.Add(action);
        if (action == "resume") return Task.FromResult(State("service_starting", true, "down", "unknown"));
        return Task.FromResult(response);
    }
    static void Click(string name) {
        var button = panel.Element<Button>(name);
        Assert(button.IsEnabled, "enabled " + name);
        button.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
    }
    static Pairing FixturePair()
    {
        var p = new JavaScriptSerializer().Deserialize<Pairing>(File.ReadAllText("build/fixture.json"));
        p.expiresAt = DateTimeOffset.UtcNow.AddMinutes(10).ToUnixTimeMilliseconds();
        return p;
    }
    static string Text(string name) { return panel.Element<TextBlock>(name).Text; }
    static void Assert(bool condition, string reason)
    {
        if (!condition) throw new Exception(reason);
        passed++;
    }
    static void Capture(string name)
    {
        var view = (System.Windows.FrameworkElement)panel.Element<Grid>("Overlay").Parent;
        double w = panel.Window.Width, h = panel.Window.Height;
        view.Measure(new Size(w,h));
        view.Arrange(new Rect(0,0,w,h));
        view.UpdateLayout();
        var bitmap = new RenderTargetBitmap((int)w,(int)h,96,96,PixelFormats.Pbgra32);
        bitmap.Render(view);
        var png = new PngBitmapEncoder();
        png.Frames.Add(BitmapFrame.Create(bitmap));
        using (var output = File.Create("build/panel-" + name + ".png")) png.Save(output);
    }
    [STAThread]
    static int Main()
    {
        try { Test(); return 0; }
        catch (Exception e)
        {
            for (; e != null; e = e.InnerException)
                Console.Error.WriteLine(e.GetType().FullName + " " + e.Message + "\n" + e.StackTrace);
            return 1;
        }
    }
    static void Test()
    {
        Theme.PersistPreference = false;
        var exeBytes = File.ReadAllBytes("build/Twig.exe");
        // Confirm DPI manifest is embedded (check raw bytes for PerMonitorV2 ASCII/UTF-16).
        string asText = System.Text.Encoding.ASCII.GetString(exeBytes);
        Assert(asText.Contains("PerMonitorV2") || System.Text.Encoding.Unicode.GetString(exeBytes).Contains("PerMonitorV2"), "panel exe embeds PerMonitorV2 DPI manifest");
        string unused = Path.Combine(Path.GetTempPath(), "临时 panel " + Guid.NewGuid().ToString("N"));
        var adapter = new Adapter(new[] { "--state", unused });
        var missing = adapter.Run("doctor").GetAwaiter().GetResult();
        Assert(missing.code == "setup_required" && missing.message.Contains("安装") && !Directory.Exists(unused), "UTF-8 adapter, no setup side effects");
        var same = new Adapter(new[] { "--state", unused.ToUpperInvariant() + "\\" });
        var other = new Adapter(new[] { "--state", unused + "-other" });
        Assert(adapter.EventName == same.EventName && adapter.EventName != other.EventName, "single-instance scope");
        string managed = Path.Combine(Path.GetTempPath(), "临时 panel " + Guid.NewGuid().ToString("N"));
        string managedRoot = Path.Combine(managed, "install", "generations", "current");
        Directory.CreateDirectory(managedRoot);
        File.WriteAllText(Path.Combine(managedRoot, ".twig-generation.json"), "{\"application\":\"twig\",\"schema\":1,\"ready\":true,\"generationId\":\"current\",\"deviceId\":\"managed-device\"}");
        File.WriteAllText(Path.Combine(managed, "config.json"), "{\"application\":\"twig\",\"schema\":1,\"deviceId\":\"managed-device\"}");
        File.WriteAllText(Path.Combine(managed, "install", "active.json"), "{\"schema\":1,\"generationId\":\"current\",\"deviceId\":\"managed-device\",\"root\":\"" + managedRoot.Replace("\\", "\\\\") + "\"}");
        Assert(Adapter.InstalledState(managedRoot) == managed, "direct panel launch resolves its verified managed installation");
        File.WriteAllText(Path.Combine(managed, "install", "active.json"), "{\"deviceId\":\"another-device\",\"root\":\"" + managedRoot.Replace("\\", "\\\\") + "\"}");
        Assert(Adapter.InstalledState(managedRoot) == null, "managed state resolution refuses a mismatched device identity");
        Directory.Delete(managed, true);
        Assert(Adapter.InstalledState(unused) == null, "source checkouts do not invent a managed state");
        new Application();
        using (panel = new Panel(Fake, (action,input,progress)=>{
            calls.Add(action);
            var synthetic=State("ready",true,"ready","ready");
            if(action=="authorize")
                synthetic.accounts=new []{new Entry {name="Studio",id="sample"}};
            if(action=="revoke") { synthetic.phones=new Entry[0]; synthetic.phoneCount=0; }
            return Task.FromResult(synthetic);
        }))
        {
            Assert(System.Windows.Media.TextOptions.GetTextRenderingMode(panel.Window) == TextRenderingMode.Grayscale &&
                System.Windows.Media.TextOptions.GetTextFormattingMode(panel.Window) == TextFormattingMode.Ideal,
                "window uses grayscale antialiasing and ideal text metrics");
            Assert(System.Windows.Media.TextOptions.GetTextRenderingMode(panel.Element<TextBlock>("PairHint")) == TextRenderingMode.Grayscale &&
                System.Windows.Media.TextOptions.GetTextRenderingMode(panel.Element<Button>("Pair")) == TextRenderingMode.Grayscale,
                "labels and buttons inherit grayscale antialiasing");
            Assert(System.Windows.Media.TextOptions.GetTextHintingMode(panel.Element<TextBlock>("Headline")) != TextHintingMode.Fixed,
                "headline does not lock glyph pixels to grid (hinting auto)");
            Assert(panel.Element<TextBlock>("Headline").FontFamily.Source.Contains("Noto Sans SC") &&
                panel.Element<TextBlock>("Headline").FontFamily.Source.Contains("Segoe UI"),
                "font stack uses Segoe UI for latin and Noto Sans SC to avoid YaHei embedded bitmap strikes");
            response = State("service_not_running",false,"unknown","unknown");
            panel.Execute("doctor").GetAwaiter().GetResult();
            Assert(Text("PrimaryLabel") == "开启服务" && !panel.Element<Button>("Pair").IsEnabled, "stopped");
            Assert(System.Windows.Automation.AutomationProperties.GetName(panel.Element<Button>("Primary")) == "开启服务", "primary button accessible name");
            Capture("paused");
            // Hover overlay must never paint over button text (ContentPresenter is the last child in template Grid)
            foreach (string btnId in new[] { "Primary", "Secondary", "Pair", "Settings" }) {
                var btn = panel.Element<Button>(btnId);
                var grid = btn.Template.FindName("Box", btn) as System.Windows.FrameworkElement;
                var rootGrid = grid.Parent as System.Windows.Controls.Panel;
                int textIdx = -1, hoverIdx = -1;
                for (int ci = 0; ci < rootGrid.Children.Count; ci++) {
                    if (rootGrid.Children[ci] is System.Windows.Controls.ContentPresenter) textIdx = ci;
                    if (ci < 2 || true) {}
                    if (object.ReferenceEquals(rootGrid.Children[ci], rootGrid.Children[1]) && hoverIdx < 0) hoverIdx = 1;
                }
                Assert(textIdx > 1, btnId + " content renders above hover/press overlays");
            }
            response = State("desktop_normal_exit_required",true,"down","ready");
            Click("Primary");
            Assert(calls[1] == "start" && Text("Headline").Contains("重新打开"), "start");
            response.manualResume = true;
            Click("Check");
            Capture("restart");
            panel.Apply(State("running", true, "ready", "unknown"), "status");
            Assert(Text("Headline") != "可以连接了", "local reconnection still needs a verified conversation read");
            Click("Check");
            Click("Primary");
            Assert(panel.Armed, "explicit wait");
            Click("Primary");
            Assert(!panel.Armed, "cancel wait");
            Click("Primary");
            response = State("desktop_not_running",true,"down","unknown");
            response.manualResume = true;
            panel.Execute("status").GetAwaiter().GetResult();
            Assert(!panel.Armed && calls[calls.Count-1] == "resume", "one shot");
            response = State("ready",true,"ready","ready");
            Click("Check");
            Assert(Text("Headline") == "可以连接了" && Text("PhoneState").Contains("已授权"), "ready");
            Capture("ready");
            response = State("running",true,"ready","unknown");
            panel.Execute("status").GetAwaiter().GetResult();
            Assert(Text("RelayState") == "已连通", "preserve recent relay result");
            Click("Address");
            Assert(Text("Endpoint") == response.endpoint, "address");
            Click("CloseDialog");
            Assert(!calls.Contains("pair") && !calls.Contains("stop"), "checks never mutate");
            response.pairing = new JavaScriptSerializer().Deserialize<Pairing>(File.ReadAllText("build/fixture.json"));
            response.pairing.expiresAt = DateTimeOffset.UtcNow.AddMinutes(10).ToUnixTimeMilliseconds();
            Click("Pair");
            Assert(Text("Digits") == "0123 4567" && Text("Countdown").Contains("失效"), "leading zeroes");
            Capture("pair");
            var flaky = State("relay_unavailable", true, "ready", "down");
            panel.Apply(flaky, "status");
            Assert(panel.Element<Image>("QR").Source != null && Text("Digits") == "0123 4567", "transient relay hiccup keeps QR");
            response.phoneCount++;
            panel.Execute("status").GetAwaiter().GetResult();
            Assert(Text("DialogTitle").Contains("新授权") && Text("Digits") == "" && panel.Element<Image>("QR").Source == null, "pair consumed");
            Click("CloseDialog");
            response = State("ready", true, "ready", "ready");
            response.phoneCount = 1;
            panel.Execute("doctor").GetAwaiter().GetResult();
            response.pairing = FixturePair();
            panel.Execute("pair").GetAwaiter().GetResult();
            var pairField = typeof(Panel).GetField("pairing", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic);
            var livePair = (Pairing)pairField.GetValue(panel);
            livePair.expiresAt = DateTimeOffset.UtcNow.AddSeconds(-1).ToUnixTimeMilliseconds();
            typeof(Panel).GetMethod("Countdown", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).Invoke(panel, null);
            Assert(Text("Digits") == "--------" && panel.Element<FrameworkElement>("QRExpired").Visibility == Visibility.Visible && !panel.Element<Button>("CopyLink").IsEnabled, "expired pairing hides QR and disables link copy");
            Capture("expired");
            response.pairing = FixturePair();
            Click("RefreshQR");
            Assert(Text("Digits") == "0123 4567" && panel.Element<FrameworkElement>("QRExpired").Visibility != Visibility.Visible, "regenerated pairing restores QR");
            Click("CloseDialog");
            response.phoneCount = 1;
            Click("Primary");
            Click("Cancel");
            Assert(!calls.Contains("stop"), "cancel stop");
            Click("Primary");
            response = State("stopped",false,"unknown","unknown");
            response.ok = true;
            Click("Confirm");
            Assert(calls[calls.Count-1] == "stop" && Text("Badge").Contains("暂停"), "stop");
            response = State("authentication_boundary_failed", true,"ready","down");
            Click("Check");
            Assert(!panel.Element<Button>("Pair").IsEnabled && Text("Headline") != "可以连接了", "identity failure");
            response = State("running", true,"ready","unknown");
            panel.Execute("status").GetAwaiter().GetResult();
            Assert(!panel.Element<Button>("Pair").IsEnabled, "unsafe relay stays blocked");
            Click("Help");
            Capture("help");
            Click("CloseDialog");
            response=State("relay_not_configured",false,"unknown","unknown");
            response.endpoint="";
            response.phoneCount=0;
            panel.Apply(response,"doctor");
            Assert(Text("PrimaryLabel")=="设置连接","first run has a clear action");
            Capture("welcome");
            Click("Primary");
            Assert(panel.Element<StackPanel>("CloudBox").IsVisible || panel.Element<StackPanel>("CloudBox").Visibility==Visibility.Visible,"first run cloud");
            Click("SaveSetup");
            Assert(panel.Element<ComboBox>("Account").SelectedIndex==0,"single account preselected");
            Capture("cloud");
            panel.Window.UpdateLayout();
            panel.Element<RadioButton>("Custom").IsChecked=true;
            Assert(panel.Element<StackPanel>("CustomBox").Visibility==Visibility.Visible,"provided endpoint form");
            Capture("custom");
            panel.Element<RadioButton>("Cloud").IsChecked=true;
            response=State("ready",true,"ready","ready");
            response.phones=new []{new Entry {name="Mate 70",id="example-id",createdAt=1234567890000}};
            Click("SaveSetup");
            Assert(calls[calls.Count-3]=="configure"&&calls[calls.Count-2]=="start"&&calls[calls.Count-1]=="doctor","configure then connect and verify");
            Click("Devices");
            Capture("devices");
            Click("Revoke");
            Assert(!calls.Contains("revoke"),"revocation requires confirmation");
            Capture("revoke-confirm");
            Click("Revoke");
            Assert(calls[calls.Count-1]=="revoke"&&panel.Element<ListBox>("PhoneList").Items.Count==0,"revocation updates the list");
            Click("CloseDialog");

            // Dark theme pass: status, pairing, settings, stop confirmation.
            response = State("ready", true, "ready", "ready");
            response.phones = new [] { new Entry { name = "Pixel 9 Pro", id = "phone-abcdef", createdAt = 1730000000000 } };
            panel.Apply(response, "doctor");
            Click("ThemeToggle");
            Assert(Theme.IsDark, "dark theme toggled from toolbar button");
            Capture("dark-ready");
            Click("Primary");
            Capture("dark-confirm-stop");
            Assert(panel.Element<Border>("ConfirmFooter").Visibility == Visibility.Visible && Equals(panel.Element<Button>("Confirm").Content, "暂停服务"), "stop confirmation dialog");
            Click("Cancel");
            response = State("ready", true, "ready", "ready");
            response.pairing = FixturePair();
            Click("Pair");
            Capture("dark-pair");
            Click("CloseDialog");
            response.code = "service_not_running";
            response.running = false;
            response.canStop = false;
            response.native = "unknown";
            response.relay = "unknown";
            panel.Apply(response, "status");
            Click("Settings");
            Capture("dark-settings");
            Click("CloseDialog");
            panel.Element<CheckBox>("AutoStart").IsChecked = true;
            Capture("autostart-on");
            panel.Element<CheckBox>("AutoStart").IsChecked = false;
            Click("ThemeToggle");
            Assert(!Theme.IsDark, "light theme toggled back from toolbar button");
        }

        Console.WriteLine("Panel: {0} checks passed.", passed);
    }
}
