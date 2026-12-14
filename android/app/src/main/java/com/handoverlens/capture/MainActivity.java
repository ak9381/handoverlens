package com.handoverlens.capture;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.ImageFormat;
import android.graphics.Matrix;
import android.graphics.RectF;
import android.graphics.SurfaceTexture;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.params.OutputConfiguration;
import android.hardware.camera2.params.SessionConfiguration;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.Image;
import android.media.ImageReader;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.provider.Settings;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.text.InputType;
import android.util.Size;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.Surface;
import android.view.TextureView;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * SmartSnagFix Capture, camera first: point and shoot, tap where the problem is, say or type what's wrong, send.
 * It lands in Jira as a punch item; SmartSnagFix drafts the trade and QA confirms it at triage.
 * Screens: camera (unit and room carried forward), pin and note, sent.
 */
public class MainActivity extends Activity {
    private static final int SPEECH = 2, CAM_PERM = 10, MIC_PERM = 11;
    private enum Screen { SIGN_IN, CAMERA, PIN, SENT, WAITING }
    // The web app's tokens (DESIGN.md): paper and ink, blueprint blue only for the one action; flat, no shadows, no gradients.
    static final int GROUND = 0xFFEEEEEE, PAPER = 0xFFF6F6F6, RAISED = 0xFFFAFAFA, INK = 0xFF1E1F21, SUBTLE = 0xFF4E5054,
            RULE_BOLD = 0xFF7D7D7D, ACCENT = 0xFF1E4E8C, ON_ACCENT = 0xFFF6F6F6, REFUSED = 0xFFB3261E;
    static final int[] PALETTE = {GROUND, PAPER, RAISED, INK, SUBTLE, RULE_BOLD, ACCENT, ON_ACCENT, REFUSED};

    private final ExecutorService io = Executors.newSingleThreadExecutor();
    // Thumbs load beside the main queue, so a slow picture never holds up a Send.
    private final ExecutorService thumbIo = Executors.newFixedThreadPool(2);
    static final String CHROME = "com.android.chrome";
    private SecretStore secrets;
    private Place place;
    private FrameLayout frame;
    private Screen screen = Screen.SIGN_IN;
    private Units.Catalog catalog;
    private String catalogNote = "";

    // The defect being captured; kept in fields so a rotation (handled here, not by a restart) keeps it.
    private byte[] jpeg;
    private Bitmap bmp;
    private double px = -1, py = -1;
    private String noteText = "", status = "", sentKey, sentUrl, sentPlace;
    private boolean sending, askedCamera, askingCamera;

    // Camera (plain camera2: a live preview with no library, and the shot stays in memory, never in the gallery).
    private HandlerThread camThread;
    private Handler camHandler;
    private CameraDevice cam;
    private CameraCaptureSession session;
    private ImageReader reader;
    private TextureView preview;
    private Size previewSize;
    private int sensorDeg, shotRotation;
    private Button shutter;

    // Views of the current screen.
    private TextView statusView, placeBar, waitingEntry;
    private LinearLayout waitingBody;

    // "Waiting on me": one JQL call feeds both the camera's count and the list.
    private java.util.List<Waiting.Row> waitingRows;
    private String waitingError, myName;
    private boolean waitingOff, waitingLoading, sample;
    private long waitingAt;
    private final java.util.Map<String, Bitmap> thumbs = new java.util.HashMap<>();
    private EditText note;
    private Button talk;
    private SpeechRecognizer rec;
    private boolean listening;
    private long downAt;
    private Object backCallback;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        secrets = new SecretStore(this);
        place = new Place(this, "place");
        frame = new FrameLayout(this);
        frame.setBackgroundColor(GROUND);
        setContentView(frame);
        camThread = new HandlerThread("camera");
        camThread.start();
        camHandler = new Handler(camThread.getLooper());
        // The camera screen itself opens in onResume.
        if (secrets.has()) { loadCatalog(); screen = Screen.CAMERA; } else showSignIn(null);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (screen == Screen.CAMERA) show(Screen.CAMERA);
        // Back from the browser, where a decision may have been taken: read the list again (at most once a minute).
        if ((screen == Screen.CAMERA || screen == Screen.WAITING) && SystemClock.uptimeMillis() - waitingAt > 60_000) refreshWaiting();
    }

    @Override
    protected void onPause() {
        super.onPause();
        stopListening();
        closeCamera();
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        if (rec != null) rec.destroy();
        camThread.quitSafely();
        io.shutdown();
        thumbIo.shutdown();
    }

    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        if (screen != Screen.SIGN_IN) show(screen);
    }

    // ---------- back ----------
    /** Pin: back is Retake. Sent: back is Next defect. Camera and sign in: the system's back (leave the app). */
    private void goBack() {
        if (screen == Screen.PIN && !sending) retake();
        else if (screen == Screen.WAITING) show(Screen.CAMERA);
        else if (screen == Screen.SENT) nextDefect();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (screen == Screen.PIN || screen == Screen.SENT || screen == Screen.WAITING) goBack(); else super.onBackPressed();
    }

    private void handleBack(boolean on) {
        if (Build.VERSION.SDK_INT < 33) return; // older phones call onBackPressed
        android.window.OnBackInvokedDispatcher d = getOnBackInvokedDispatcher();
        if (backCallback != null) d.unregisterOnBackInvokedCallback((android.window.OnBackInvokedCallback) backCallback);
        backCallback = null;
        if (on) {
            android.window.OnBackInvokedCallback cb = this::goBack;
            d.registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, cb);
            backCallback = cb;
        }
    }

    private void show(Screen s) {
        if (screen == Screen.PIN && note != null) noteText = note.getText().toString();
        stopListening();
        closeCamera();
        screen = s;
        frame.removeAllViews();
        statusView = null;
        placeBar = null;
        waitingEntry = null;
        waitingBody = null;
        note = null;
        talk = null;
        handleBack(s == Screen.PIN || s == Screen.SENT || s == Screen.WAITING);
        lightBars(s != Screen.CAMERA);
        if (s == Screen.CAMERA) showCamera();
        else if (s == Screen.PIN) showPin();
        else if (s == Screen.SENT) showSent();
        else if (s == Screen.WAITING) showWaiting();
        frame.requestApplyInsets(); // new views only get the bar sizes on a fresh pass
    }

    // ---------- sign in (once) ----------
    private void showSignIn(String error) {
        screen = Screen.SIGN_IN;
        frame.removeAllViews();
        handleBack(false);
        lightBars(true);
        ScrollView scroll = new ScrollView(this);
        LinearLayout root = column(dp(20));
        scroll.addView(root);
        padForBars(scroll);
        frame.addView(scroll);
        frame.requestApplyInsets();
        title(text(root, "SmartSnagFix Capture", 24, INK));
        text(root, "Sign in to your Atlassian site once. Your API token is encrypted on this phone and only sent to your site. Make one at id.atlassian.com, Security, API tokens.", 15, SUBTLE);
        EditText site = field(root, "Site", "your-site.atlassian.net", InputType.TYPE_TEXT_VARIATION_URI, secrets.site());
        EditText email = field(root, "Atlassian email", "you@example.com", InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS, secrets.email());
        EditText token = field(root, "API token", "Paste your API token", InputType.TYPE_TEXT_VARIATION_PASSWORD, "");
        if (error != null) text(root, error, 15, REFUSED);
        Button go = button(root, "Sign in", true, 64);
        go.setOnClickListener(v -> {
            String s = site.getText().toString().trim(), e = email.getText().toString().trim(), tk = token.getText().toString().trim();
            if (s.isEmpty() || e.isEmpty() || tk.isEmpty()) { (s.isEmpty() ? site : e.isEmpty() ? email : token).setError("Fill this in."); return; }
            go.setEnabled(false);
            io.execute(() -> {
                try {
                    new JiraClient(s, e, tk).whoami();
                    secrets.save(s, e, tk);
                    runOnUiThread(() -> { loadCatalog(); show(Screen.CAMERA); });
                } catch (Exception ex) {
                    runOnUiThread(() -> showSignIn(ex instanceof java.net.UnknownHostException ? "Can't reach " + s + ". Check the site name and your connection." : ex.getMessage()));
                }
            });
        });
    }

    /** Units and rooms come from the SmartSnagFix project in Jira; the demo list is only a fallback. */
    private void loadCatalog() {
        io.execute(() -> {
            Units.Catalog found = null;
            try { found = new JiraClient(secrets.site(), secrets.email(), secrets.token()).loadUnits(); } catch (Exception ignored) { }
            final Units.Catalog cat = found != null ? found : Units.demo();
            runOnUiThread(() -> {
                catalog = cat;
                catalogNote = cat.fromJira ? "" : "No SmartSnagFix project found: using the built-in demo list.";
                refreshPlace();
                refreshWaiting();
                if (screen == Screen.CAMERA && preview != null && place.unit(catalog) == null) pickPlace();
            });
        });
    }

    // ---------- unit and room, carried forward ----------
    private String placeWords() {
        if (catalog == null) return place.savedLabel().isEmpty() ? "Loading units" : "Loading units for " + place.savedLabel();
        Units.Unit u = place.unit(catalog);
        String r = place.room(catalog);
        return u == null || r == null ? "Pick unit and room" : u.label + ", " + r;
    }

    private void refreshPlace() {
        if (placeBar == null) return;
        // The caret only once the list is there to pick from: a caret on a loading label promises a menu that isn't.
        placeBar.setText(catalog == null ? placeWords() : placeWords() + "  ▾");
        placeBar.setContentDescription(catalog == null ? placeWords() : placeWords() + ". Change unit and room.");
        if (screen == Screen.CAMERA && statusView != null && status.isEmpty()) setStatus(catalogNote);
    }

    private void pickPlace() {
        if (catalog == null) { setStatus("Still loading units."); return; }
        String[] labels = new String[catalog.units.size()];
        for (int i = 0; i < labels.length; i++) labels[i] = catalog.units.get(i).label;
        new AlertDialog.Builder(this).setTitle("Which unit?")
                .setItems(labels, (d, i) -> pickRoom(catalog.units.get(i)))
                .setNegativeButton("Cancel", null).show();
    }

    /** Kept out of the way (a long press on the unit bar, then a confirm), so a gloved tap never signs out. */
    private void askSignOut() {
        new AlertDialog.Builder(this).setMessage("Sign out of " + secrets.site() + "? You'll need your API token to sign in again.")
                .setPositiveButton("Sign out", (d, i) -> { secrets.clear(); closeCamera(); showSignIn(null); })
                .setNegativeButton("Cancel", null).show();
    }

    private void pickRoom(Units.Unit u) {
        new AlertDialog.Builder(this).setTitle("Which room in " + u.label + "?")
                .setItems(u.rooms, (d, i) -> { place.set(u, u.rooms[i]); refreshPlace(); })
                .setNegativeButton("Cancel", null).show();
    }

    private TextView placeBar(boolean overCamera) {
        TextView t = new TextView(this);
        t.setTextSize(19);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setTextColor(INK);
        t.setGravity(Gravity.CENTER);
        t.setMinHeight(dp(56));
        t.setPadding(dp(22), dp(8), dp(22), dp(8));
        t.setBackground(box(RAISED, RULE_BOLD));
        t.setOnClickListener(v -> pickPlace());
        if (overCamera) t.setOnLongClickListener(v -> { askSignOut(); return true; });
        placeBar = t;
        refreshPlace();
        return t;
    }

    // ---------- screen 1: point and shoot ----------
    private void showCamera() {
        frame.setBackgroundColor(Color.BLACK);
        FrameLayout over = new FrameLayout(this);
        padForBars(over);
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            if (askingCamera) return;
            if (!askedCamera) { askedCamera = askingCamera = true; requestPermissions(new String[]{Manifest.permission.CAMERA}, CAM_PERM); return; }
            frame.setBackgroundColor(GROUND);
            lightBars(true);
            LinearLayout col = column(dp(24));
            col.setGravity(Gravity.BOTTOM);
            text(col, "SmartSnagFix needs the camera to photograph defects. Turn on Camera for this app in Settings.", 20, INK);
            button(col, "Open settings", true, 72).setOnClickListener(v ->
                    startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))));
            over.addView(col, new FrameLayout.LayoutParams(-1, -1));
            frame.addView(over, new FrameLayout.LayoutParams(-1, -1));
            return;
        }
        preview = new TextureView(this);
        preview.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        preview.setSurfaceTextureListener(new TextureView.SurfaceTextureListener() {
            @Override public void onSurfaceTextureAvailable(SurfaceTexture st, int w, int h) { openCamera(); }
            @Override public void onSurfaceTextureSizeChanged(SurfaceTexture st, int w, int h) { fitPreview(); }
            @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture st) { return true; }
            @Override public void onSurfaceTextureUpdated(SurfaceTexture st) { }
        });
        frame.addView(preview, new FrameLayout.LayoutParams(-1, -1));

        FrameLayout.LayoutParams top = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        top.topMargin = dp(12);
        over.addView(placeBar(true), top);

        statusView = new TextView(this);
        statusView.setTextColor(PAPER);
        statusView.setTextSize(16);
        statusView.setGravity(Gravity.CENTER);
        statusView.setPadding(dp(16), dp(10), dp(16), dp(10));
        statusView.setBackground(box(INK, INK));
        statusView.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        FrameLayout.LayoutParams sl = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        sl.bottomMargin = dp(214);
        sl.leftMargin = sl.rightMargin = dp(16);
        over.addView(statusView, sl);
        setStatus(status.isEmpty() ? catalogNote : status);

        shutter = new Button(this);
        GradientDrawable ring = new GradientDrawable();
        ring.setShape(GradientDrawable.OVAL);
        ring.setStroke(dp(5), GROUND);
        GradientDrawable dot = new GradientDrawable();
        dot.setShape(GradientDrawable.OVAL);
        dot.setColor(GROUND);
        LayerDrawable face = new LayerDrawable(new android.graphics.drawable.Drawable[]{ring, dot});
        face.setLayerInset(1, dp(10), dp(10), dp(10), dp(10));
        shutter.setBackground(face);
        shutter.setStateListAnimator(null);
        shutter.setContentDescription("Take photo");
        shutter.setOnClickListener(v -> shoot());
        FrameLayout.LayoutParams shl = new FrameLayout.LayoutParams(dp(92), dp(92), Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        shl.bottomMargin = dp(32);
        over.addView(shutter, shl);

        // Above the shutter row: the items whose next decision is mine (hidden until the list is read, or if the site has no index yet).
        waitingEntry = new TextView(this);
        waitingEntry.setTextSize(18);
        waitingEntry.setTypeface(Typeface.DEFAULT_BOLD);
        waitingEntry.setTextColor(PAPER);
        waitingEntry.setGravity(Gravity.CENTER);
        waitingEntry.setMinHeight(dp(56));
        waitingEntry.setPadding(dp(20), dp(8), dp(20), dp(8));
        waitingEntry.setBackground(box(INK, RULE_BOLD));
        waitingEntry.setOnClickListener(v -> { show(Screen.WAITING); refreshWaiting(); });
        FrameLayout.LayoutParams wl = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        wl.bottomMargin = dp(140);
        over.addView(waitingEntry, wl);
        refreshWaitingEntry();
        frame.addView(over, new FrameLayout.LayoutParams(-1, -1));
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        super.onRequestPermissionsResult(req, perms, res);
        if (req == CAM_PERM) askingCamera = false;
        if (req == CAM_PERM && screen == Screen.CAMERA) show(Screen.CAMERA);
        if (req == MIC_PERM && res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED) setStatus("The microphone is on: hold to talk.");
        else if (req == MIC_PERM) setStatus("No microphone, so type it instead.");
    }

    private void openCamera() {
        if (cam != null || preview == null || !preview.isAvailable()) return;
        try {
            CameraManager m = getSystemService(CameraManager.class);
            String id = null;
            for (String c : m.getCameraIdList()) {
                Integer f = m.getCameraCharacteristics(c).get(CameraCharacteristics.LENS_FACING);
                if (f != null && f == CameraCharacteristics.LENS_FACING_BACK) { id = c; break; }
            }
            if (id == null) id = m.getCameraIdList()[0];
            CameraCharacteristics ch = m.getCameraCharacteristics(id);
            Integer so = ch.get(CameraCharacteristics.SENSOR_ORIENTATION);
            sensorDeg = so == null ? 90 : so;
            StreamConfigurationMap map = ch.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
            Size shot = pickShot(map.getOutputSizes(ImageFormat.JPEG));
            previewSize = pickPreview(map.getOutputSizes(SurfaceTexture.class), shot);
            final ImageReader r = ImageReader.newInstance(shot.getWidth(), shot.getHeight(), ImageFormat.JPEG, 2);
            r.setOnImageAvailableListener(ir -> {
                byte[] raw;
                try (Image img = ir.acquireLatestImage()) {
                    if (img == null) return;
                    ByteBuffer buf = img.getPlanes()[0].getBuffer();
                    raw = new byte[buf.remaining()];
                    buf.get(raw);
                }
                onShot(raw);
            }, camHandler);
            reader = r;
            m.openCamera(id, new CameraDevice.StateCallback() {
                @Override public void onOpened(CameraDevice d) { cam = d; startPreview(d, r); }
                @Override public void onDisconnected(CameraDevice d) { d.close(); if (cam == d) cam = null; }
                @Override public void onError(CameraDevice d, int e) {
                    d.close();
                    if (cam == d) cam = null;
                    runOnUiThread(() -> setStatus("The camera isn't available. Close other camera apps and try again."));
                }
            }, camHandler);
        } catch (SecurityException e) {
            runOnUiThread(() -> show(Screen.CAMERA));
        } catch (Exception e) {
            setStatus("The camera isn't available: " + e.getMessage());
        }
    }

    /** 4:3 at about 1600 px on the long side is plenty: the photo is cut to 800 px before it leaves the phone. */
    private static Size pickShot(Size[] sizes) {
        Size best = null, biggest = sizes[0];
        for (Size s : sizes) {
            int big = Math.max(s.getWidth(), s.getHeight());
            if ((long) s.getWidth() * s.getHeight() > (long) biggest.getWidth() * biggest.getHeight()) biggest = s;
            if (big >= 1600 && s.getWidth() * 3 == s.getHeight() * 4 && (best == null || (long) s.getWidth() * s.getHeight() < (long) best.getWidth() * best.getHeight())) best = s;
        }
        return best != null ? best : biggest;
    }

    private static Size pickPreview(Size[] sizes, Size shot) {
        Size best = null;
        for (Size s : sizes) {
            boolean same = (long) s.getWidth() * shot.getHeight() == (long) s.getHeight() * shot.getWidth();
            if (same && Math.max(s.getWidth(), s.getHeight()) <= 1920 && (best == null || s.getWidth() > best.getWidth())) best = s;
        }
        return best != null ? best : sizes[0];
    }

    private void startPreview(CameraDevice d, ImageReader r) {
        runOnUiThread(() -> {
            if (cam != d || preview == null || !preview.isAvailable()) return;
            SurfaceTexture st = preview.getSurfaceTexture();
            st.setDefaultBufferSize(previewSize.getWidth(), previewSize.getHeight());
            fitPreview();
            Surface s = new Surface(st);
            try {
                d.createCaptureSession(new SessionConfiguration(SessionConfiguration.SESSION_REGULAR,
                        Arrays.asList(new OutputConfiguration(s), new OutputConfiguration(r.getSurface())), camHandler::post,
                        new CameraCaptureSession.StateCallback() {
                            @Override public void onConfigured(CameraCaptureSession cs) {
                                if (cam != d) { cs.close(); return; }
                                session = cs;
                                try {
                                    CaptureRequest.Builder b = d.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
                                    b.addTarget(s);
                                    b.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE);
                                    cs.setRepeatingRequest(b.build(), null, camHandler);
                                } catch (Exception e) { runOnUiThread(() -> setStatus("The camera stopped. Close the app and open it again.")); }
                            }
                            @Override public void onConfigureFailed(CameraCaptureSession cs) { runOnUiThread(() -> setStatus("The camera couldn't start.")); }
                        }));
            } catch (Exception e) { setStatus("The camera couldn't start: " + e.getMessage()); }
        });
    }

    /** Fill the screen with the preview, cropping the edges rather than stretching. */
    private void fitPreview() {
        if (preview == null || previewSize == null) return;
        float vw = preview.getWidth(), vh = preview.getHeight(), pw = previewSize.getWidth(), ph = previewSize.getHeight();
        if (vw == 0 || vh == 0) return;
        int rot = displayRotation();
        float cx = vw / 2f, cy = vh / 2f;
        Matrix m = new Matrix();
        if (rot == Surface.ROTATION_90 || rot == Surface.ROTATION_270) {
            RectF view = new RectF(0, 0, vw, vh), buf = new RectF(0, 0, ph, pw);
            buf.offset(cx - buf.centerX(), cy - buf.centerY());
            m.setRectToRect(view, buf, Matrix.ScaleToFit.FILL);
            float s = Math.max(vh / ph, vw / pw);
            m.postScale(s, s, cx, cy);
            m.postRotate(90 * (rot - 2), cx, cy);
        } else {
            // Upright already, but stretched to the view: undo the stretch, then scale up to cover.
            float s = Math.max(vw / ph, vh / pw);
            m.setScale(ph * s / vw, pw * s / vh, cx, cy);
            if (rot == Surface.ROTATION_180) m.postRotate(180, cx, cy);
        }
        preview.setTransform(m);
    }

    @SuppressWarnings("deprecation")
    private int displayRotation() { return getWindowManager().getDefaultDisplay().getRotation(); }

    private void shoot() {
        CameraCaptureSession cs = session;
        if (cs == null || cam == null || reader == null) { setStatus("The camera is starting."); return; }
        // Still loading: shoot anyway under the place carried from last time; Send checks it against the list.
        if (catalog == null ? place.savedLabel().isEmpty() : place.room(catalog) == null) { pickPlace(); return; }
        shotRotation = (sensorDeg - displayRotation() * 90 + 360) % 360;
        shutter.setEnabled(false);
        shutter.setAlpha(0.5f);
        try {
            CaptureRequest.Builder b = cam.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE);
            b.addTarget(reader.getSurface());
            b.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE);
            cs.capture(b.build(), null, camHandler);
        } catch (Exception e) {
            shutter.setEnabled(true);
            shutter.setAlpha(1f);
            setStatus("Couldn't take the photo: " + e.getMessage());
        }
    }

    private void onShot(byte[] raw) {
        try {
            byte[] small = shrink(raw, shotRotation);
            Bitmap b = BitmapFactory.decodeByteArray(small, 0, small.length);
            runOnUiThread(() -> {
                jpeg = small;
                bmp = b;
                px = py = -1;
                noteText = "";
                status = "";
                show(Screen.PIN);
            });
        } catch (Exception e) {
            runOnUiThread(() -> { setStatus("Couldn't read the photo: " + e.getMessage()); show(Screen.CAMERA); });
        }
    }

    private void closeCamera() {
        if (session != null) { try { session.close(); } catch (Exception ignored) { } session = null; }
        if (cam != null) { cam.close(); cam = null; }
        if (reader != null) { reader.close(); reader = null; }
        preview = null;
        shutter = null;
    }

    /**
     * Downscale to 800 px, turn upright and JPEG under 160 KB, so SmartSnagFix can fingerprint and keep it. The copy
     * is encoded fresh from pixels, so it carries no EXIF and no GPS; the full-size shot only ever lived in memory.
     */
    static byte[] shrink(byte[] raw, int rotation) {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(raw, 0, raw.length, o);
        int sample = 1;
        while (Math.max(o.outWidth, o.outHeight) / (sample * 2) >= 800) sample *= 2;
        o = new BitmapFactory.Options();
        o.inSampleSize = sample;
        Bitmap b = BitmapFactory.decodeByteArray(raw, 0, raw.length, o);
        float scale = Math.min(1f, 800f / Math.max(b.getWidth(), b.getHeight()));
        Matrix m = new Matrix();
        m.postScale(scale, scale);
        m.postRotate(rotation);
        b = Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true);
        int q = 80;
        ByteArrayOutputStream out;
        do {
            out = new ByteArrayOutputStream();
            b.compress(Bitmap.CompressFormat.JPEG, q, out);
            q -= 10;
        } while (out.size() > 160_000 && q > 30);
        return out.toByteArray();
    }

    // ---------- screen 2: pin and note ----------
    private void showPin() {
        PinImageView photo = new PinImageView(this);
        photo.setImageBitmap(bmp);
        photo.px = px;
        photo.py = py;
        photo.setContentDescription(px < 0 ? "Photo: tap where the problem is." : "Photo with the defect marked. Tap again to move the mark.");
        photo.setOnClickListener(v -> { px = photo.px; py = photo.py; if (px >= 0) setStatus(""); });
        LinearLayout col = withPhoto(photo, placeBar(false));
        text(col, "Tap the photo where the problem is.", 15, SUBTLE).setGravity(Gravity.CENTER);

        note = new EditText(this);
        note.setId(View.generateViewId());
        label(col, "What's wrong", note);
        note.setHint("For example: cracked tile by the sink");
        note.setTextSize(18);
        note.setTextColor(INK);
        note.setHintTextColor(SUBTLE);
        note.setMinHeight(dp(56));
        note.setMaxLines(3);
        note.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        note.setPadding(dp(14), dp(10), dp(14), dp(10));
        note.setBackground(box(RAISED, RULE_BOLD));
        note.setText(noteText);
        col.addView(note, new LinearLayout.LayoutParams(-1, -2));

        statusView = text(col, "", 16, REFUSED);
        statusView.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        setStatus(status);

        talk = button(col, "Hold to talk", false, 72);
        talk.setTextSize(20);
        talk.setContentDescription("Hold to talk. Say what's wrong. Double tap to start or stop.");
        talk.setOnTouchListener((v, e) -> {
            if (e.getAction() == MotionEvent.ACTION_DOWN) { downAt = SystemClock.uptimeMillis(); startListening(); }
            else if (e.getAction() == MotionEvent.ACTION_UP || e.getAction() == MotionEvent.ACTION_CANCEL) {
                // A long hold ends when let go; a quick tap keeps listening until a pause (easier in gloves).
                if (SystemClock.uptimeMillis() - downAt > 600) stopListeningSoon();
            }
            return true;
        });
        // TalkBack's double tap arrives as a click: start, or stop if already listening.
        talk.setOnClickListener(v -> { if (listening) stopListeningSoon(); else startListening(); });

        LinearLayout row = new LinearLayout(this);
        LinearLayout.LayoutParams rl = new LinearLayout.LayoutParams(-1, -2);
        rl.topMargin = dp(10);
        col.addView(row, rl);
        Button again = button(null, "Retake", false, 64);
        again.setContentDescription("Retake the photo");
        again.setOnClickListener(v -> { if (!sending) retake(); });
        row.addView(again, new LinearLayout.LayoutParams(0, dp(64), 1));
        Button send = button(null, sending ? "Sending" : "Send", true, 64);
        send.setTextSize(20);
        send.setEnabled(!sending);
        send.setContentDescription("Send to SmartSnagFix");
        send.setOnClickListener(v -> send(send));
        LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(0, dp(64), 2);
        sp.leftMargin = dp(10);
        row.addView(send, sp);
    }

    private void retake() {
        jpeg = null;
        bmp = null;
        px = py = -1;
        noteText = "";
        status = "";
        show(Screen.CAMERA);
    }

    private void startListening() {
        if (listening) return;
        if (!SpeechRecognizer.isRecognitionAvailable(this)) { sayIt(); return; }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, MIC_PERM);
            return;
        }
        if (rec == null) {
            rec = SpeechRecognizer.createSpeechRecognizer(this);
            rec.setRecognitionListener(new RecognitionListener() {
                @Override public void onResults(Bundle r) {
                    ArrayList<String> said = r.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    listeningDone();
                    if (said != null && !said.isEmpty()) addWords(said.get(0));
                }
                @Override public void onError(int e) {
                    listeningDone();
                    setStatus(e == SpeechRecognizer.ERROR_NO_MATCH || e == SpeechRecognizer.ERROR_SPEECH_TIMEOUT ? "Didn't catch that. Hold to talk and try again, or type it."
                            : e == SpeechRecognizer.ERROR_NETWORK || e == SpeechRecognizer.ERROR_NETWORK_TIMEOUT ? "Talking needs a signal here. Type it instead."
                            : "Couldn't listen, so type it instead.");
                }
                @Override public void onReadyForSpeech(Bundle p) { }
                @Override public void onBeginningOfSpeech() { }
                @Override public void onRmsChanged(float v) { }
                @Override public void onBufferReceived(byte[] b) { }
                @Override public void onEndOfSpeech() { }
                @Override public void onPartialResults(Bundle p) { }
                @Override public void onEvent(int t, Bundle p) { }
            });
        }
        listening = true;
        setStatus("");
        if (talk != null) { talk.setText("Listening. Let go when done."); flat(talk, true); }
        rec.startListening(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName()));
    }

    /** Let go: stop recording and wait for the words. */
    private void stopListeningSoon() { if (listening && rec != null) rec.stopListening(); }

    /** Leaving the screen: drop whatever was being said. */
    private void stopListening() {
        if (listening && rec != null) rec.cancel();
        listeningDone();
    }

    private void listeningDone() {
        listening = false;
        if (talk != null) { talk.setText("Hold to talk"); flat(talk, false); }
    }

    private void addWords(String words) {
        if (note == null) return;
        String cur = note.getText().toString().trim();
        note.setText(cur.isEmpty() ? words : cur + " " + words);
        note.setSelection(note.getText().length());
    }

    /** No in-app recognizer on this phone: the system's speech screen, as before. */
    private void sayIt() {
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_PROMPT, "Say what's wrong");
        try { startActivityForResult(i, SPEECH); } catch (Exception e) { setStatus("Speech isn't available on this phone. Type it instead."); }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == SPEECH && res == RESULT_OK && data != null) {
            ArrayList<String> said = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (said != null && !said.isEmpty()) addWords(said.get(0));
        }
    }

    private void send(Button send) {
        String text = note.getText().toString().trim();
        Units.Unit u = place.unit(catalog);
        String room = place.room(catalog);
        if (u == null || room == null) { pickPlace(); return; }
        if (px < 0) { setStatus("Tap the photo where the problem is."); return; }
        if (text.length() < 5) { setStatus("Say or type what's wrong, in a few words."); return; }
        if (jpeg == null) { retake(); return; }
        noteText = text;
        sending = true;
        send.setEnabled(false);
        send.setText("Sending");
        setStatus("");
        final String project = catalog.projectKey, where = u.label + ", " + room;
        final byte[] photo = jpeg;
        final double x = px, y = py;
        io.execute(() -> {
            try {
                JiraClient j = new JiraClient(secrets.site(), secrets.email(), secrets.token());
                String key = j.raise(project, u.id, u.label, room, text, x, y);
                j.attach(key, photo);
                runOnUiThread(() -> {
                    sending = false;
                    sentKey = key;
                    sentUrl = j.browseUrl(key);
                    sentPlace = where;
                    show(Screen.SENT);
                });
            } catch (Exception e) {
                // Nothing is lost: the photo, mark and words stay on this screen, and Send tries again.
                runOnUiThread(() -> {
                    sending = false;
                    status = "Not sent: " + (e instanceof java.io.IOException ? "no connection." : e.getMessage()) + " Press Send to try again.";
                    if (screen == Screen.PIN) show(Screen.PIN);
                });
            }
        });
    }

    // ---------- screen 3: sent ----------
    private void showSent() {
        TextView t = title(text(null, sentTitle(sentKey), 24, INK));
        PinImageView photo = new PinImageView(this);
        photo.pinnable = false;
        photo.setImageBitmap(bmp);
        photo.px = px;
        photo.py = py;
        photo.setContentDescription("The photo, with the defect marked");
        LinearLayout col = withPhoto(photo, t, text(null, sentPlace, 16, SUBTLE));
        TextView n = text(col, noteText, 18, INK);
        n.setMaxLines(3);
        Button ask = button(col, "Ask SmartSnagFix", false, 64);
        ask.setTextSize(20);
        ask.setContentDescription("Ask SmartSnagFix about " + sentKey + ". Opens it in the browser.");
        final String url = sentUrl;
        ask.setOnClickListener(v -> openInBrowser(url));
        Button next = button(col, "Next defect", true, 72);
        next.setTextSize(20);
        next.setContentDescription("Next defect, same unit and room");
        next.setOnClickListener(v -> nextDefect());
    }

    private void nextDefect() { retake(); }

    // ---------- waiting on me ----------
    private JiraClient client() throws Exception { return new JiraClient(secrets.site(), secrets.email(), secrets.token()); }

    /** One JQL call as the signed-in person; its rows feed the camera's count and the list. */
    private void refreshWaiting() {
        if (sample || waitingOff || waitingLoading || catalog == null || !catalog.fromJira || !secrets.has()) return;
        waitingLoading = true;
        if (screen == Screen.WAITING && waitingError != null) { waitingError = null; fillWaiting(); }
        final Units.Catalog cat = catalog;
        io.execute(() -> {
            java.util.List<Waiting.Row> rows = null;
            String name = myName;
            int refused = 0;
            boolean offline = false;
            try {
                JiraClient j = client();
                rows = j.waitingOnMe(cat);
                if (rows.isEmpty() && name == null) { try { name = j.whoami(); } catch (Exception ignored) { } }
            } catch (JiraClient.HttpError e) {
                refused = e.code;
            } catch (Exception e) {
                offline = true;
            }
            final java.util.List<Waiting.Row> got = rows;
            final String who = name;
            final int code = refused;
            final boolean noSignal = offline;
            runOnUiThread(() -> {
                waitingLoading = false;
                waitingAt = SystemClock.uptimeMillis();
                if (sample) return;
                if (code == 401) { showSignIn("Sign in again: your site did not accept the saved API token."); return; }
                myName = who;
                if (got != null) { waitingRows = got; waitingError = null; }
                // 400: the site has no SmartSnagFix waiting index yet (the JQL alias is unknown), so hide the entry.
                else if (code == 400) { waitingOff = true; waitingError = "Not set up on this site yet."; }
                else waitingError = noSignal ? "No signal, so try again." : "Jira could not answer (" + code + "), so try again.";
                refreshWaitingEntry();
                if (screen == Screen.WAITING) fillWaiting();
            });
        });
    }

    private void refreshWaitingEntry() {
        if (waitingEntry == null) return;
        boolean on = !waitingOff && (waitingRows != null || waitingError != null);
        waitingEntry.setVisibility(on ? View.VISIBLE : View.GONE);
        String n = waitingRows == null ? "" : Waiting.count(waitingRows.size());
        waitingEntry.setText(n.isEmpty() ? "Waiting on me" : "Waiting on me  " + n);
        waitingEntry.setContentDescription(n.isEmpty() ? "Waiting on me. Opens the list." : "Waiting on me, " + n + ". Opens the list.");
    }

    private void showWaiting() {
        frame.setBackgroundColor(GROUND);
        LinearLayout outer = column(dp(16));
        padForBars(outer);
        frame.addView(outer, new FrameLayout.LayoutParams(-1, -1));

        LinearLayout head = new LinearLayout(this);
        head.setGravity(Gravity.CENTER_VERTICAL);
        outer.addView(head, new LinearLayout.LayoutParams(-1, -2));
        Button back = button(null, "Camera", false, 56);
        back.setContentDescription("Back to the camera");
        back.setPadding(dp(20), 0, dp(20), 0);
        back.setOnClickListener(v -> show(Screen.CAMERA));
        head.addView(back, new LinearLayout.LayoutParams(-2, dp(56)));
        head.addView(new View(this), new LinearLayout.LayoutParams(0, 1, 1));
        Button again = button(null, "Refresh", false, 56);
        again.setContentDescription("Refresh the list");
        again.setPadding(dp(20), 0, dp(20), 0);
        again.setOnClickListener(v -> refreshWaiting());
        head.addView(again, new LinearLayout.LayoutParams(-2, dp(56)));

        ScrollView scroll = new ScrollView(this);
        waitingBody = column(0);
        scroll.addView(waitingBody);
        // Pull down at the top to refresh (the Refresh button does the same for TalkBack and gloves).
        final float[] downY = {-1};
        scroll.setOnTouchListener((v, e) -> {
            if (e.getAction() == MotionEvent.ACTION_DOWN) downY[0] = scroll.getScrollY() == 0 ? e.getY() : -1;
            else if (e.getAction() == MotionEvent.ACTION_UP && downY[0] >= 0 && scroll.getScrollY() == 0 && e.getY() - downY[0] > dp(96)) refreshWaiting();
            return false;
        });
        LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(-1, 0, 1);
        sp.topMargin = dp(8);
        outer.addView(scroll, sp);
        fillWaiting();
    }

    private void fillWaiting() {
        if (waitingBody == null) return;
        waitingBody.removeAllViews();
        LinearLayout title = new LinearLayout(this);
        title.setGravity(Gravity.CENTER_VERTICAL);
        title.addView(title(text(null, "Waiting on me", 24, INK)), new LinearLayout.LayoutParams(0, -2, 1));
        if (waitingRows != null && waitingError == null) {
            TextView n = text(null, Waiting.count(waitingRows.size()), 24, INK);
            n.setTypeface(Typeface.DEFAULT_BOLD);
            n.setContentDescription(waitingRows.size() == 1 ? "1 item" : Waiting.count(waitingRows.size()) + " items");
            title.addView(n);
        }
        waitingBody.addView(title, new LinearLayout.LayoutParams(-1, -2));
        TextView live = text(waitingBody, "", 18, INK);
        live.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        if (waitingError != null) {
            live.setText(waitingError);
            live.setTextColor(waitingOff ? INK : REFUSED);
            if (!waitingOff) button(waitingBody, "Retry", true, 64).setOnClickListener(v -> refreshWaiting());
            return;
        }
        if (waitingRows == null || waitingLoading && waitingRows.isEmpty()) { live.setText("Loading"); return; }
        if (waitingRows.isEmpty()) {
            live.setText("Nothing waits on you.");
            if (myName != null) text(waitingBody, "Signed in as " + myName + ".", 16, SUBTLE);
            return;
        }
        live.setVisibility(View.GONE);
        long now = System.currentTimeMillis();
        for (Waiting.Row r : waitingRows) waitingBody.addView(waitingRow(r, now));
    }

    /** Photo first, then the decision word and key, the place, and how long it has waited. One tap opens it in the browser. */
    private View waitingRow(Waiting.Row r, long now) {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setMinimumHeight(dp(88));
        row.setPadding(0, dp(12), 0, dp(12));
        // A 1 dp rule under each row; the ripple is the press feedback (no shadow, no card).
        LayerDrawable under = new LayerDrawable(new android.graphics.drawable.Drawable[]{new android.graphics.drawable.ColorDrawable(GROUND), new android.graphics.drawable.ColorDrawable(RULE_BOLD)});
        under.setLayerGravity(1, Gravity.BOTTOM | Gravity.FILL_HORIZONTAL);
        under.setLayerHeight(1, dp(1));
        row.setBackground(new android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(RULE_BOLD), under, null));

        View thumb;
        Bitmap b = r.thumbId == null ? null : thumbs.get(r.thumbId);
        if (r.thumbId == null) {
            TextView none = new TextView(this);
            none.setText("No photo");
            none.setTextSize(12);
            none.setTextColor(SUBTLE);
            none.setGravity(Gravity.CENTER);
            GradientDrawable dash = new GradientDrawable();
            dash.setColor(PAPER);
            dash.setStroke(dp(1), RULE_BOLD, dp(4), dp(3));
            none.setBackground(dash);
            thumb = none;
        } else {
            android.widget.ImageView img = new android.widget.ImageView(this);
            img.setScaleType(android.widget.ImageView.ScaleType.CENTER_CROP);
            img.setBackground(box(PAPER, RULE_BOLD));
            img.setPadding(dp(1), dp(1), dp(1), dp(1));
            if (b != null) img.setImageBitmap(b); else loadThumb(r.thumbId, img);
            thumb = img;
        }
        thumb.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        row.addView(thumb, new LinearLayout.LayoutParams(dp(64), dp(64)));

        LinearLayout mid = column(0);
        LinearLayout.LayoutParams ml = new LinearLayout.LayoutParams(0, -2, 1);
        ml.leftMargin = dp(14);
        row.addView(mid, ml);
        TextView top = text(mid, r.word + "  " + r.key, 18, INK);
        top.setTypeface(Typeface.DEFAULT_BOLD);
        top.setPadding(0, 0, 0, dp(2));
        TextView where = text(mid, r.place, 16, SUBTLE);
        where.setPadding(0, 0, 0, 0);
        where.setMaxLines(2);
        String age = Waiting.age(r.since, now);
        TextView ago = text(row, age, 16, SUBTLE);
        ago.setPadding(dp(10), 0, 0, 0);

        row.setContentDescription(r.word + " " + r.key + ", " + r.place + (age.isEmpty() ? "" : ", waiting " + Waiting.spoken(age)) + ". Opens in the browser.");
        row.setFocusable(true);
        row.setClickable(true);
        row.setOnClickListener(v -> openInBrowser(JiraClient.browseUrl(secrets.site(), r.key)));
        return row;
    }

    private void loadThumb(String id, android.widget.ImageView into) {
        thumbIo.execute(() -> {
            try {
                byte[] data = client().thumbnail(id);
                BitmapFactory.Options o = new BitmapFactory.Options();
                o.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(data, 0, data.length, o);
                int step = 1;
                while (Math.min(o.outWidth, o.outHeight) / (step * 2) >= dp(64)) step *= 2;
                o = new BitmapFactory.Options();
                o.inSampleSize = step;
                Bitmap b = BitmapFactory.decodeByteArray(data, 0, data.length, o);
                if (b == null) return;
                runOnUiThread(() -> { thumbs.put(id, b); into.setImageBitmap(b); });
            } catch (Exception ignored) { } // the row still opens; the frame stays empty
        });
    }

    // ---------- open in the browser ----------
    /**
     * Opens the item in Chrome by package, so the Jira mobile app (which shows no SmartSnagFix panel) does not catch
     * the link; without Chrome, the system's chooser. Web links only.
     */
    static Intent browserIntent(PackageManager pm, String url) {
        Uri u = Uri.parse(url);
        if (!"https".equals(u.getScheme()) && !"http".equals(u.getScheme())) throw new IllegalArgumentException("not a web link");
        Intent view = new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE);
        Intent chrome = new Intent(view).setPackage(CHROME);
        if (chrome.resolveActivity(pm) != null) return chrome;
        return Intent.createChooser(view, "Open in a browser");
    }

    private void openInBrowser(String url) {
        try { startActivity(browserIntent(getPackageManager(), url)); }
        catch (Exception e) { setStatus("No browser on this phone opens " + url); }
    }

    // ---------- small view helpers ----------
    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private void setStatus(String s) {
        status = s == null ? "" : s;
        if (statusView == null) return;
        statusView.setText(status);
        statusView.setVisibility(status.isEmpty() ? View.GONE : View.VISIBLE);
    }

    /** Android 15 and later draw behind the system bars: keep content clear of them and of the keyboard. */
    private void padForBars(View v) {
        final int l = v.getPaddingLeft(), t = v.getPaddingTop(), r = v.getPaddingRight(), b = v.getPaddingBottom();
        v.setOnApplyWindowInsetsListener((x, in) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
                x.setPadding(l + i.left, t + i.top, r + i.right, b + i.bottom);
            } else {
                x.setPadding(l + in.getSystemWindowInsetLeft(), t + in.getSystemWindowInsetTop(), r + in.getSystemWindowInsetRight(), b + in.getSystemWindowInsetBottom());
            }
            return in;
        });
        v.requestApplyInsets();
    }

    /** Dark icons on paper, light icons over the camera. */
    private void lightBars(boolean light) {
        if (Build.VERSION.SDK_INT < 30) return;
        WindowInsetsController c = getWindow().getInsetsController();
        if (c == null) return;
        int both = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        c.setSystemBarsAppearance(light ? both : 0, both);
    }

    private LinearLayout column(int pad) {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setPadding(pad, pad, pad, pad);
        return c;
    }

    private TextView text(ViewGroup parent, String s, int sp, int color) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        t.setPadding(0, dp(6), 0, dp(6));
        if (parent != null) parent.addView(t);
        return t;
    }

    /**
     * Upright: one column, the head, then the photo filling the middle, then the rest. On its side: the photo on the
     * left, the head and the rest on the right. Returns the column the rest goes into.
     */
    private LinearLayout withPhoto(PinImageView photo, View... head) {
        frame.setBackgroundColor(GROUND);
        boolean wide = getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        LinearLayout outer = column(dp(16));
        if (wide) outer.setOrientation(LinearLayout.HORIZONTAL);
        padForBars(outer);
        frame.addView(outer, new FrameLayout.LayoutParams(-1, -1));
        LinearLayout side = wide ? column(0) : outer;
        for (View h : head) side.addView(h, new LinearLayout.LayoutParams(-1, -2));
        if (wide) {
            outer.addView(photo, new LinearLayout.LayoutParams(0, -1, 1));
            LinearLayout.LayoutParams sl = new LinearLayout.LayoutParams(0, -1, 1);
            sl.leftMargin = dp(16);
            ScrollView scroll = new ScrollView(this);
            scroll.addView(side);
            outer.addView(scroll, sl);
        } else {
            LinearLayout.LayoutParams pl = new LinearLayout.LayoutParams(-1, 0, 1);
            pl.topMargin = dp(10);
            outer.addView(photo, pl);
        }
        return side;
    }

    private EditText field(ViewGroup parent, String name, String hint, int type, String value) {
        EditText e = new EditText(this);
        e.setId(View.generateViewId());
        label(parent, name, e).setPadding(0, dp(14), 0, dp(4));
        e.setHint(hint);
        e.setHintTextColor(SUBTLE);
        e.setTextColor(INK);
        e.setTextSize(18);
        e.setPadding(dp(14), dp(10), dp(14), dp(10));
        e.setBackground(box(RAISED, RULE_BOLD));
        e.setInputType(InputType.TYPE_CLASS_TEXT | type);
        e.setText(value);
        e.setMinHeight(dp(56));
        parent.addView(e);
        return e;
    }

    /** Square with 2 dp corners and a 1 dp rule, as the web's controls (no pill, no soft radius). */
    private GradientDrawable box(int fill, int stroke) {
        GradientDrawable d = new GradientDrawable();
        d.setCornerRadius(dp(2));
        d.setColor(fill);
        d.setStroke(dp(1), stroke);
        return d;
    }

    /** Titles: sans bold 24 sp, a heading for TalkBack (no serif italic). */
    private TextView title(TextView t) {
        t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setAccessibilityHeading(true);
        return t;
    }

    /** A visible label above an input, tied to it so TalkBack reads it (a hint alone disappears once typed in). */
    private TextView label(ViewGroup parent, String s, View input) {
        TextView l = text(parent, s, 16, INK);
        l.setTypeface(Typeface.DEFAULT_BOLD);
        l.setLabelFor(input.getId());
        return l;
    }

    /** The key the server returned; while there is none yet, "Sending" (never a placeholder key). */
    static String sentTitle(String key) {
        return key == null || !key.matches("[A-Z][A-Z0-9_]*-[1-9][0-9]*") ? "Sending" : key + " sent";
    }

    /** Filled blueprint blue (the one action) or ink on raised paper; never Material gray, never an elevation shadow. */
    private void flat(Button b, boolean filled) {
        b.setBackground(box(filled ? ACCENT : RAISED, filled ? ACCENT : RULE_BOLD));
        b.setTextColor(filled ? ON_ACCENT : INK);
        b.setStateListAnimator(null);
        b.setElevation(0);
    }

    /** A big flat button; added to parent when one is given (full width), else the caller places it. */
    private Button button(ViewGroup parent, String s, boolean primary, int heightDp) {
        Button b = new Button(this);
        b.setText(s);
        b.setAllCaps(false);
        b.setTextSize(18);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setGravity(Gravity.CENTER);
        b.setMinHeight(dp(heightDp));
        flat(b, primary);
        if (parent != null) {
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, dp(heightDp));
            lp.topMargin = dp(10);
            parent.addView(b, lp);
        }
        return b;
    }
}
