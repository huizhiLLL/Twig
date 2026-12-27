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

        static readonly Dictionary<string, string> Light = new Dictionary<string, string> {
            { "WindowBg", "#FFFFFF" },
            { "SurfaceBg", "#FFFFFF" },
            { "SidebarBg", "#F9F9F9" },
            { "InsetBg", "#F9F9F9" },
            { "InputBg", "#FFFFFF" },
            { "ElevatedBg", "#FFFFFF" },
            { "ScrimBg", "#2E000000" },
            { "TextPrimary", "#1A1C1F" },
            { "TextSecondary", "#5D5D5D" },
            { "TextTertiary", "#8F8F8F" },
            { "IconPrimary", "#1A1C1F" },
            { "IconSecondary", "#5D5D5D" },
            { "TextAccent", "#0169CC" },
            { "AccentBlue", "#0285FF" },
            { "AccentSoftBg", "#E5F3FF" },
            { "AccentSoftBorder", "#99CEFF" },
            { "BorderLight", "#0D000000" },
            { "Border", "#14000000" },
            { "BorderStrong", "#1F000000" },
            { "WindowBorder", "#24000000" },
            { "InputBorder", "#1A000000" },
            { "InputBorderHover", "#29000000" },
            { "FocusRing", "#0285FF" },
            { "PrimaryBtnBg", "#1A1C1F" },
            { "PrimaryBtnHover", "#303030" },
            { "PrimaryBtnPressed", "#0D0D0D" },
            { "PrimaryBtnFg", "#FFFFFF" },
            { "PrimaryBtnDisabledBg", "#EAEAEA" },
            { "PrimaryBtnDisabledFg", "#A3A3A3" },
            { "SecondaryBtnBg", "#FFFFFF" },
            { "SecondaryBtnHover", "#0D000000" },
            { "SecondaryBtnPressed", "#14000000" },
            { "SecondaryBtnBorder", "#1A000000" },
            { "GhostBtnHover", "#14000000" },
            { "GhostBtnPressed", "#1F000000" },
            { "SegmentedTrack", "#F3F3F3" },
            { "SegmentedSelected", "#FFFFFF" },
            { "SegmentedSelectedBorder", "#14000000" },
            { "SwitchTrack", "#DFDFDF" },
            { "SwitchTrackHover", "#CDCDCD" },
            { "SwitchTrackOn", "#0285FF" },
            { "SuccessDot", "#00A240" },
            { "SuccessText", "#007A2E" },
            { "SuccessSoftBg", "#EDFAF2" },
            { "WarningDot", "#E25507" },
            { "WarningText", "#B9480D" },
            { "WarningSoftBg", "#FFF5F0" },
            { "DangerText", "#E02E2A" },
            { "DangerBg", "#FFF5F5" },
            { "DangerBgHover", "#FFE7E7" },
            { "DangerBorder", "#FFD4D4" },
            { "DangerSolid", "#E02E2A" },
            { "DangerSolidHover", "#C42622" },
            { "TooltipBg", "#181818" },
            { "TooltipFg", "#FFFFFF" },
            { "ScrollThumb", "#26000000" },
            { "ScrollThumbHover", "#40000000" }
        };

        static readonly Dictionary<string, string> Dark = new Dictionary<string, string> {
            { "WindowBg", "#181818" },
            { "SurfaceBg", "#212121" },
            { "SidebarBg", "#121212" },
            { "InsetBg", "#181818" },
            { "InputBg", "#181818" },
            { "ElevatedBg", "#242424" },
            { "ScrimBg", "#80000000" },
            { "TextPrimary", "#DFDFDF" },
            { "TextSecondary", "#AFAFAF" },
            { "TextTertiary", "#8F8F8F" },
            { "IconPrimary", "#E6E6E6" },
            { "IconSecondary", "#AFAFAF" },
            { "TextAccent", "#339CFF" },
            { "AccentBlue", "#0285FF" },
            { "AccentSoftBg", "#182B40" },
            { "AccentSoftBorder", "#2B4C73" },
            { "BorderLight", "#0FFFFFFF" },
            { "Border", "#14FFFFFF" },
            { "BorderStrong", "#29FFFFFF" },
            { "WindowBorder", "#2EFFFFFF" },
            { "InputBorder", "#26FFFFFF" },
            { "InputBorderHover", "#40FFFFFF" },
            { "FocusRing", "#339CFF" },
            { "PrimaryBtnBg", "#F5F5F5" },
            { "PrimaryBtnHover", "#E0E0E0" },
            { "PrimaryBtnPressed", "#CFCFCF" },
            { "PrimaryBtnFg", "#0D0D0D" },
            { "PrimaryBtnDisabledBg", "#2E2E2E" },
            { "PrimaryBtnDisabledFg", "#737373" },
            { "SecondaryBtnBg", "#242424" },
            { "SecondaryBtnHover", "#2E2E2E" },
            { "SecondaryBtnPressed", "#383838" },
            { "SecondaryBtnBorder", "#26FFFFFF" },
            { "GhostBtnHover", "#1FFFFFFF" },
            { "GhostBtnPressed", "#29FFFFFF" },
            { "SegmentedTrack", "#0FFFFFFF" },
            { "SegmentedSelected", "#303030" },
            { "SegmentedSelectedBorder", "#29FFFFFF" },
            { "SwitchTrack", "#414141" },
            { "SwitchTrackHover", "#4F4F4F" },
            { "SwitchTrackOn", "#0285FF" },
            { "SuccessDot", "#40C977" },
            { "SuccessText", "#40C977" },
            { "SuccessSoftBg", "#132B1D" },
            { "WarningDot", "#FF8549" },
            { "WarningText", "#FF9E6C" },
            { "WarningSoftBg", "#2A1D16" },
            { "DangerText", "#FF8583" },
            { "DangerBg", "#2D1B1B" },
            { "DangerBgHover", "#3B2222" },
            { "DangerBorder", "#592D2D" },
            { "DangerSolid", "#E02E2A" },
            { "DangerSolidHover", "#C42622" },
            { "TooltipBg", "#303030" },
            { "TooltipFg", "#F5F5F5" },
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
