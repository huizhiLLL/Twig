using System;
using System.Collections.Generic;
using System.IO;
using System.Windows;
using System.Windows.Data;
using System.Windows.Media;
using System.Windows.Shapes;
using System.Windows.Media.Effects;
using Microsoft.Win32;

namespace RemoteVibe
{
    internal static class Theme
    {
        static ResourceDictionary resources;
        static string mode = "system";

        static readonly string[] BrushKeys = new string[] {
            "WindowBg", "SurfaceBg", "SidebarBg", "InsetBg", "InputBg", "ElevatedBg", "ScrimBg",
            "TextPrimary", "TextSecondary", "TextTertiary", "IconPrimary", "IconSecondary",
            "TextAccent", "AccentBlue", "AccentSoftBg", "AccentSoftBorder",
            "BorderLight", "Border", "BorderStrong", "WindowBorder", "InputBorder", "InputBorderHover", "FocusRing",
            "PrimaryBtnBg", "PrimaryBtnHover", "PrimaryBtnPressed", "PrimaryBtnFg", "PrimaryBtnDisabledBg", "PrimaryBtnDisabledFg",
            "SecondaryBtnBg", "SecondaryBtnHover", "SecondaryBtnPressed", "SecondaryBtnBorder",
            "GhostBtnHover", "GhostBtnPressed",
            "SegmentedTrack", "SegmentedSelected", "SegmentedSelectedBorder",
            "SwitchTrack", "SwitchTrackHover", "SwitchTrackOn",
            "SuccessDot", "SuccessText", "SuccessSoftBg", "WarningDot", "WarningText", "WarningSoftBg",
            "DangerText", "DangerBg", "DangerBgHover", "DangerBorder", "DangerSolid", "DangerSolidHover",
            "TooltipBg", "TooltipFg", "ScrollThumb", "ScrollThumbHover"
        };

        // Mirrors the mobile web design tokens in web/src/style.css (--ds-*).
        static readonly Dictionary<string, string> Light = new Dictionary<string, string> {
            { "WindowBg", "#FFFFFF" },
            { "SurfaceBg", "#FFFFFF" },
            { "SidebarBg", "#F5F5F6" },
            { "InsetBg", "#F5F5F6" },
            { "InputBg", "#FFFFFF" },
            { "ElevatedBg", "#FFFFFF" },
            { "ScrimBg", "#520F1216" },
            { "TextPrimary", "#202124" },
            { "TextSecondary", "#63666B" },
            { "TextTertiary", "#8E9096" },
            { "IconPrimary", "#202124" },
            { "IconSecondary", "#63666B" },
            { "TextAccent", "#3B4A5A" },
            { "AccentBlue", "#3B4A5A" },
            { "AccentSoftBg", "#E6E9ED" },
            { "AccentSoftBorder", "#C5D0DC" },
            { "BorderLight", "#E6E6E9" },
            { "Border", "#E6E6E9" },
            { "BorderStrong", "#D8DADF" },
            { "WindowBorder", "#D8DADF" },
            { "InputBorder", "#E6E6E9" },
            { "InputBorderHover", "#C8CBD2" },
            { "FocusRing", "#63666B" },
            { "PrimaryBtnBg", "#202124" },
            { "PrimaryBtnHover", "#34363A" },
            { "PrimaryBtnPressed", "#161719" },
            { "PrimaryBtnFg", "#FFFFFF" },
            { "PrimaryBtnDisabledBg", "#ECECEE" },
            { "PrimaryBtnDisabledFg", "#8E9096" },
            { "SecondaryBtnBg", "#FFFFFF" },
            { "SecondaryBtnHover", "#0D000000" },
            { "SecondaryBtnPressed", "#ECECEE" },
            { "SecondaryBtnBorder", "#E6E6E9" },
            { "GhostBtnHover", "#0D000000" },
            { "GhostBtnPressed", "#ECECEE" },
            { "SegmentedTrack", "#F5F5F6" },
            { "SegmentedSelected", "#FFFFFF" },
            { "SegmentedSelectedBorder", "#E6E6E9" },
            { "SwitchTrack", "#E6E6E9" },
            { "SwitchTrackHover", "#D8DADF" },
            { "SwitchTrackOn", "#3B4A5A" },
            { "SuccessDot", "#3D8B72" },
            { "SuccessText", "#3D8B72" },
            { "SuccessSoftBg", "#EEF4F2" },
            { "WarningDot", "#B07D3B" },
            { "WarningText", "#B07D3B" },
            { "WarningSoftBg", "#FAF4EB" },
            { "DangerText", "#C0564F" },
            { "DangerBg", "#FBF1F0" },
            { "DangerBgHover", "#F7E4E2" },
            { "DangerBorder", "#EFD4D1" },
            { "DangerSolid", "#C0564F" },
            { "DangerSolidHover", "#A8463F" },
            { "TooltipBg", "#202124" },
            { "TooltipFg", "#FFFFFF" },
            { "ScrollThumb", "#26000000" },
            { "ScrollThumbHover", "#40000000" }
        };

        static readonly Dictionary<string, string> Dark = new Dictionary<string, string> {
            { "WindowBg", "#171819" },
            { "SurfaceBg", "#171819" },
            { "SidebarBg", "#232426" },
            { "InsetBg", "#1D1E20" },
            { "InputBg", "#171819" },
            { "ElevatedBg", "#1D1E20" },
            { "ScrimBg", "#8A0F1216" },
            { "TextPrimary", "#F1F1F2" },
            { "TextSecondary", "#B2B4B8" },
            { "TextTertiary", "#83858B" },
            { "IconPrimary", "#F1F1F2" },
            { "IconSecondary", "#B2B4B8" },
            { "TextAccent", "#C5D0DC" },
            { "AccentBlue", "#C5D0DC" },
            { "AccentSoftBg", "#2B3138" },
            { "AccentSoftBorder", "#3B4A5A" },
            { "BorderLight", "#323337" },
            { "Border", "#323337" },
            { "BorderStrong", "#404246" },
            { "WindowBorder", "#323337" },
            { "InputBorder", "#323337" },
            { "InputBorderHover", "#4A4C52" },
            { "FocusRing", "#83858B" },
            { "PrimaryBtnBg", "#F1F1F2" },
            { "PrimaryBtnHover", "#DCDCE0" },
            { "PrimaryBtnPressed", "#C5D0DC" },
            { "PrimaryBtnFg", "#171819" },
            { "PrimaryBtnDisabledBg", "#2D2E31" },
            { "PrimaryBtnDisabledFg", "#83858B" },
            { "SecondaryBtnBg", "#232426" },
            { "SecondaryBtnHover", "#2D2E31" },
            { "SecondaryBtnPressed", "#37383C" },
            { "SecondaryBtnBorder", "#323337" },
            { "GhostBtnHover", "#0FFFFFFF" },
            { "GhostBtnPressed", "#1FFFFFFF" },
            { "SegmentedTrack", "#232426" },
            { "SegmentedSelected", "#2D2E31" },
            { "SegmentedSelectedBorder", "#404246" },
            { "SwitchTrack", "#2D2E31" },
            { "SwitchTrackHover", "#3B3C40" },
            { "SwitchTrackOn", "#C5D0DC" },
            { "SuccessDot", "#6FAE97" },
            { "SuccessText", "#6FAE97" },
            { "SuccessSoftBg", "#21312C" },
            { "WarningDot", "#CFA062" },
            { "WarningText", "#CFA062" },
            { "WarningSoftBg", "#30271D" },
            { "DangerText", "#D9817B" },
            { "DangerBg", "#332222" },
            { "DangerBgHover", "#402828" },
            { "DangerBorder", "#573231" },
            { "DangerSolid", "#C0564F" },
            { "DangerSolidHover", "#A8463F" },
            { "TooltipBg", "#2D2E31" },
            { "TooltipFg", "#F1F1F2" },
            { "ScrollThumb", "#33FFFFFF" },
            { "ScrollThumbHover", "#59FFFFFF" }
        };

        public static string Mode { get { return mode; } }
        public static bool IsDark { get; private set; }
        internal static bool PersistPreference = true;

        public static void EnsureResources()
        {
            EnsureApplication();
            if (resources != null) return;
            using (var stream = typeof(Theme).Assembly.GetManifestResourceStream("PanelTheme.xaml"))
            {
                if (stream == null) throw new InvalidDataException("PanelTheme.xaml missing");
                resources = (ResourceDictionary)System.Windows.Markup.XamlReader.Load(stream);
            }
            foreach (string key in BrushKeys)
            {
                if (!resources.Contains(key))
                    resources[key] = new SolidColorBrush(Colors.White);
            }
            Application.Current.Resources.MergedDictionaries.Add(resources);
            mode = LoadMode();
        }

        public static void EnsureApplication()
        {
            if (Application.Current == null) new Application();
        }

        public static void ApplySaved()
        {
            Apply(mode, false);
        }

        public static void SetMode(string value)
        {
            mode = value == "light" || value == "dark" ? value : "system";
            SaveMode(mode);
            Apply(mode, false);
        }

        public static void Toggle()
        {
            Apply(IsDark ? "light" : "dark", true);
        }

        public static void RefreshSystem()
        {
            if (mode == "system") Apply("system", false);
        }

        static void Apply(string value, bool save)
        {
            EnsureResources();
            bool dark = value == "dark" || (value != "light" && SystemDark());
            IsDark = dark;
            var map = dark ? Dark : Light;
            foreach (string key in BrushKeys)
            {
                string hex;
                if (!map.TryGetValue(key, out hex)) continue;
                var brush = new SolidColorBrush((Color)ColorConverter.ConvertFromString(hex));
                brush.Freeze();
                resources[key] = brush;
            }
            if (save) SaveMode(value);
        }

        public static Brush Brush(string key)
        {
            EnsureResources();
            if (resources.Contains(key))
            {
                var brush = resources[key] as Brush;
                if (brush != null) return brush;
            }
            return Brushes.Gray;
        }

        static bool SystemDark()
        {
            try
            {
                object raw = Registry.GetValue(
                    @"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
                    "AppsUseLightTheme", 1);
                return raw is int && (int)raw == 0;
            }
            catch { return false; }
        }

        static string LoadMode()
        {
            if (!PersistPreference) return "system";
            try
            {
                using (var key = Registry.CurrentUser.OpenSubKey(@"Software\RemoteVibe"))
                {
                    string saved = key == null ? null : key.GetValue("Theme") as string;
                    if (saved == "light" || saved == "dark") return saved;
                }
            }
            catch { }
            return "system";
        }

        static void SaveMode(string value)
        {
            if (!PersistPreference) return;
            try
            {
                using (var key = Registry.CurrentUser.CreateSubKey(@"Software\RemoteVibe"))
                {
                    if (key != null)
                    {
                        if (value == "system") key.DeleteValue("Theme", false);
                        else key.SetValue("Theme", value, RegistryValueKind.String);
                    }
                }
            }
            catch { }
        }
    }

    internal static class Icons
    {
        public const string Power = "M12,3 L12,11 M7.05,5.55 A8,8 0 1 0 16.95,5.55";
        public const string Pause = "M9,6 V18 M15,6 V18";
        public const string Refresh = "M20,11 A8,8 0 0 0 6.3,5.7 L4,8 M4,3.5 L4,8 L8.5,8 M4,13 A8,8 0 0 0 17.7,18.3 L20,16 M20,20.5 L20,16 L15.5,16";
        public const string Settings = "M21,6 H13 M9,6 H3 M21,12 H15 M11,12 H3 M21,18 H10 M6,18 H3 M13,4 V8 M15,10 V14 M10,16 V20";
        public const string Help = "M3,12 A9,9 0 1 0 21,12 A9,9 0 1 0 3,12 Z M9.2,9.3 A2.9,2.9 0 0 1 14.8,10.2 C14.8,11.8 12,12.2 12,14 M12,17.2 L12,17.21";
        public const string Clock = "M3,12 A9,9 0 1 0 21,12 A9,9 0 1 0 3,12 Z M12,7 L12,12 L15.5,14";
        public const string Close = "M6,6 L18,18 M18,6 L6,18";
        public const string Sun = "M8,12 A4,4 0 1 0 16,12 A4,4 0 1 0 8,12 Z M12,2.5 V4.5 M12,19.5 V21.5 M4.9,4.9 L6.3,6.3 M17.7,17.7 L19.1,19.1 M2.5,12 H4.5 M19.5,12 H21.5 M4.9,19.1 L6.3,17.7 M17.7,6.3 L19.1,4.9";
        public const string Moon = "M20.2,14.5 A8.5,8.5 0 1 1 9.5,3.8 A6.8,6.8 0 0 0 20.2,14.5 Z";

        public static void Set(System.Windows.Shapes.Path path, string data)
        {
            if (path == null) return;
            path.Data = Geometry.Parse(data);
        }
    }

    public sealed class NonEmptyToVisibility : IValueConverter
    {
        public object Convert(object value, Type targetType, object parameter, System.Globalization.CultureInfo culture)
        {
            return value is string && ((string)value).Length > 0 ? Visibility.Visible : Visibility.Collapsed;
        }
        public object ConvertBack(object value, Type targetType, object parameter, System.Globalization.CultureInfo culture)
        {
            throw new NotSupportedException();
        }
    }

}
