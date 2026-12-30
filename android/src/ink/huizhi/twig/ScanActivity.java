package ink.huizhi.twig;

import android.app.Activity;
import android.content.Intent;
import android.content.res.Configuration;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.graphics.ImageFormat;
import android.hardware.Camera;
import android.os.Bundle;
import android.view.Gravity;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.os.Build;
import android.view.WindowInsets;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Camera stays inside a non-exported activity. No frame is saved or sent. */
@SuppressWarnings("deprecation")
public final class ScanActivity extends Activity implements SurfaceHolder.Callback {
  private final ExecutorService decoder = Executors.newSingleThreadExecutor();
  private Camera camera;
  private SurfaceView preview;
  private TextView hint;
  private boolean active, surfaceReady;
  private boolean zh;

  @Override
  public void onCreate(Bundle state) {
    super.onCreate(state);
    Configuration settings = getResources().getConfiguration();
    zh = "zh".equals(settings.getLocales().get(0).getLanguage());
    FrameLayout frame = new FrameLayout(this);
    frame.setBackgroundColor(0xff171819);
    getWindow().setStatusBarColor(0xff171819);
    getWindow().setNavigationBarColor(0xff171819);
    getWindow().getDecorView().setSystemUiVisibility(0);
    frame.setOnApplyWindowInsetsListener(
        (view, insets) -> {
          if (Build.VERSION.SDK_INT >= 30) {
            android.graphics.Insets bars =
                insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsets.CONSUMED;
          }
          return insets;
        });
    preview = new SurfaceView(this);
    frame.addView(preview, new FrameLayout.LayoutParams(-1, -1, Gravity.CENTER));
    preview.getHolder().addCallback(this);
    hint = new TextView(this);
    hint.setText(zh ? "对准电脑上的配对二维码" : "Point at the pairing QR code on your PC");
    hint.setGravity(Gravity.CENTER);
    hint.setTextSize(16);
    hint.setTextColor(0xffececec);
    hint.setGravity(Gravity.START);
    hint.setPadding(dp(24), dp(20), dp(24), dp(20));
    GradientDrawable heading = new GradientDrawable();
    heading.setColor(0xf2171819);
    hint.setBackground(heading);
    FrameLayout.LayoutParams top = new FrameLayout.LayoutParams(-1, -2, Gravity.TOP);
    frame.addView(hint, top);
    Button back = new Button(this);
    back.setText(zh ? "取消扫码" : "Cancel scan");
    back.setTextSize(15);
    back.setTextColor(0xffececec);
    back.setAllCaps(false);
    back.setMinHeight(dp(48));
    back.setPadding(dp(24), 0, dp(24), 0);
    GradientDrawable cancel = new GradientDrawable();
    cancel.setColor(0xff232426);
    cancel.setCornerRadius(dp(14));
    cancel.setStroke(dp(1), 0xff3a3b3f);
    back.setBackground(cancel);
    back.setBackgroundTintList(ColorStateList.valueOf(0xff232426));
    back.setStateListAnimator(null);
    back.setOnClickListener(v -> finish());
    FrameLayout.LayoutParams bottom =
        new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
    bottom.bottomMargin = dp(24);
    frame.addView(back, bottom);
    setContentView(frame);
    frame.requestApplyInsets();
  }

  private int dp(int value) {
    return Math.round(value * getResources().getDisplayMetrics().density);
  }

  @Override
  protected void onResume() {
    super.onResume();
    active = true;
    startPreview();
  }

  @Override
  protected void onPause() {
    active = false;
    release();
    super.onPause();
  }

  @Override
  protected void onDestroy() {
    decoder.shutdownNow();
    super.onDestroy();
  }

  @Override
  public void surfaceCreated(SurfaceHolder holder) {
    surfaceReady = true;
    startPreview();
  }

  @Override
  public void surfaceChanged(SurfaceHolder h, int format, int w, int height) {}

  @Override
  public void surfaceDestroyed(SurfaceHolder holder) {
    surfaceReady = false;
    release();
  }

  private void release() {
    Camera old = camera;
    camera = null;
    if (old == null) return;
    try {
      old.setOneShotPreviewCallback(null);
      old.stopPreview();
    } catch (RuntimeException ignored) {
    }
    old.release();
  }

  private void failed() {
    setResult(RESULT_FIRST_USER);
    finish();
  }

  private void startPreview() {
    if (!active || !surfaceReady || camera != null || isFinishing()) return;
    try {
      Camera.CameraInfo info = new Camera.CameraInfo();
      int id = 0;
      for (; id < Camera.getNumberOfCameras(); id++) {
        Camera.getCameraInfo(id, info);
        if (info.facing == Camera.CameraInfo.CAMERA_FACING_BACK) break;
      }
      if (id == Camera.getNumberOfCameras()) {
        failed();
        return;
      }
      camera = Camera.open(id);
      camera.setErrorCallback(
          (code, device) -> {
            if (camera == device) failed();
          });
      Camera.Parameters params = camera.getParameters();
      List<String> focus = params.getSupportedFocusModes();
      if (focus.contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE))
        params.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);
      else if (focus.contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_VIDEO))
        params.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_VIDEO);
      Camera.Size size = params.getPreviewSize();
      for (Camera.Size s : params.getSupportedPreviewSizes())
        if (Math.abs(s.width - 1280) < Math.abs(size.width - 1280)) size = s;
      params.setPreviewSize(size.width, size.height);
      params.setPreviewFormat(ImageFormat.NV21);
      camera.setParameters(params);
      int rotation = getWindowManager().getDefaultDisplay().getRotation() * 90;
      int angle = (info.orientation - rotation + 360) % 360;
      camera.setDisplayOrientation(angle);
      ViewGroup viewport = (ViewGroup) preview.getParent();
      int w = angle % 180 == 0 ? size.width : size.height;
      int h = angle % 180 == 0 ? size.height : size.width;
      float scale = Math.min(viewport.getWidth() / (float) w, viewport.getHeight() / (float) h);
      preview.setLayoutParams(
          new FrameLayout.LayoutParams(
              Math.round(w * scale), Math.round(h * scale), Gravity.CENTER));
      camera.setPreviewDisplay(preview.getHolder());
      camera.startPreview();
      nextFrame(camera, size.width, size.height);
    } catch (Exception unavailable) {
      release();
      failed();
    }
  }

  // A single outstanding frame bounds CPU and memory, even on slow phones.
  private void nextFrame(Camera source, int width, int height) {
    if (camera != source || !active || isFinishing()) return;
    try {
      source.setOneShotPreviewCallback(
          (data, owner) -> {
            if (camera != owner || decoder.isShutdown()) return;
            decoder.execute(
                () -> {
                  String link = QrDecoder.decode(data, width, height);
                  runOnUiThread(
                      () -> {
                        if (!active || camera != owner || isFinishing()) return;
                        if (link != null) {
                          try {
                            PairLink.parse(link);
                            setResult(RESULT_OK, new Intent().putExtra("pair", link));
                            finish();
                            return;
                          } catch (Exception invalid) {
                            hint.setText(
                                zh
                                    ? "请扫描电脑上的配对二维码，旧版在安装码下方"
                                    : "Scan the pairing code. Older versions show it below the"
                                          + " download code.");
                          }
                        }
                        preview.postDelayed(() -> nextFrame(owner, width, height), 120);
                      });
                });
          });
    } catch (RuntimeException unavailable) {
      failed();
    }
  }
}
