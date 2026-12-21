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
import android.media.MediaRecorder;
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
import java.util.ArrayList;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * SmartSnagFix Capture, camera first: point and speak in a short clip; the frame where the finger points becomes the
 * photo with the mark on it, and the words become the note. Check, then send.
 * It lands in Jira as a punch item; SmartSnagFix drafts the trade and QA confirms it at triage.
 * Screens: camera (unit and room carried forward), pin and note, sent.
 */
public class MainActivity extends Activity {
    private static final int SPEECH = 2, CAM_PERM = 10, MIC_PERM = 11, LOOK_ANSWER = 12, PICK = 13;
    // START and the P_ screens are public mode (no sign-in): ZIP, photo and words, the read, the warranty question,
    // "report it to your builder", and the fixers near the ZIP. One decision per screen.
    private enum Screen { SIGN_IN, CAMERA, PIN, SENT, WAITING, REPORTS, RECHECK, WALK, START, P_ZIP, P_WORDS, P_READ, P_WARRANTY, P_BUILDER, P_FIXERS }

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
    private String noteText = "", status = "", sentKey, sentUrl, sentPlace, sentAt;
    private boolean sending, askedCamera, askingCamera;
    // A photo chosen from the gallery: pinned by a tap (no hand to find), and pickedAt is its own EXIF time or null.
    private boolean fromGallery, picking;
    private String pickedAt;

    // Camera (plain camera2: a live preview with no library, and the shot stays in memory, never in the gallery).
    private HandlerThread camThread;
    private Handler camHandler;
    private CameraDevice cam;
    private CameraCaptureSession session;
    private Surface previewSurface;
    private Size clipSize;
    private TextureView preview;
    private Size previewSize;
    private int sensorDeg, shotRotation;
    private Button shutter;

    // Point and speak: the clip, the sampled frames (with the hand MediaPipe found) and the words heard.
    private final ExecutorService vision = Executors.newSingleThreadExecutor();
    private final Handler ui = new Handler(android.os.Looper.getMainLooper());
    private com.google.mediapipe.tasks.vision.handlandmarker.HandLandmarker hands;
    private volatile boolean handsBroken;
    private MediaRecorder recorder;
    private boolean recording, finishing, framesDone, speechDone, askedMic, pointFound;
    private long recStart, shutterDownAt;
    private final java.util.List<Point.Sample> samples = new ArrayList<>();
    private final java.util.List<byte[]> frames = new ArrayList<>();
    private final StringBuilder heard = new StringBuilder();
    private Point.Choice chosen;
    private byte[] chosenJpeg;
    private Bitmap chosenBmp;

    // Views of the current screen.
    private TextView statusView, placeBar, waitingEntry;
    private LinearLayout waitingBody;

    // "Waiting on me": one JQL call feeds both the camera's count and the list.
    private java.util.List<Waiting.Row> waitingRows;
    private String waitingError, myName;
    private boolean waitingOff, waitingLoading, sample;
    private long waitingAt;
    private final java.util.Map<String, Bitmap> thumbs = new java.util.HashMap<>();

    // "My reports", and the re-check of one of them (recheck is null for a plain capture).
    private java.util.List<Reports.Row> reportRows;
    private String reportsError;
    private boolean reportsLoading;
    private LinearLayout reportsBody;
    private TextView reportsEntry;
    private Reports.Row recheck;
    private String verdict, sentRecheckOf;
    /** Not fixed asks one thing per screen: the words, then whether it is dangerous. */
    private boolean askDanger;
    private Boolean hazard;
    private boolean sentHazard;
    private EditText note;
    private Button talk;
    private SpeechRecognizer rec;
    private boolean listening;
    private long downAt;
    private Object backCallback;

    // Public mode: the person's ZIP (kept on the phone), the reads so far, their answers and the fixers near them.
    private boolean publicMode, looking;
    private String zip = "", lookError;
    private Public.Read read;
    // The first round's reading, which later rounds send back with the answers.
    private String firstSeen;
    private final java.util.List<String[]> answers = new ArrayList<>();
    private Public.Fixers fixerList;
    private String fixersError;
    // The photo read (docs/photo-look-contract.md): the last capture's look, polled in the background, as a card on
    // the camera and a line in My reports. Never holds the camera.
    final java.util.Map<String, org.json.JSONObject> looks = new java.util.HashMap<>();
    String lookKey;
    private long lookStarted;
    private int lookGen, answeredRound;
    private TextView lookCard;
    // Walk mode (docs/photo-look-contract.md, section 9): each capture a row at once, uploaded and read in the
    // background on its own thread, so a slow upload never holds the camera or a single capture's Send.
    private Walk walk;
    private final ExecutorService walkIo = Executors.newSingleThreadExecutor();
    private boolean walkRunning, walkAgain, walkOffline;
    private final java.util.Map<String, Bitmap> walkThumbs = new java.util.HashMap<>();
    private LinearLayout walkBody;
    private TextView walkHead, walkEntry;
    private Button walkSend;
    private String walkSig;
    private final Runnable walkTick = this::kickWalk;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        Ui.load(this);
        secrets = new SecretStore(this);
        place = new Place(this, "place");
        frame = new FrameLayout(this);
        frame.setBackgroundColor(Ui.BG);
        setContentView(frame);
        camThread = new HandlerThread("camera");
        camThread.start();
        camHandler = new Handler(camThread.getLooper());
        // The camera screen itself opens in onResume.
        zip = Public.savedZip(this);
        walk = new Walk(getFilesDir(), Walk.account(secrets.site(), secrets.email()));
        // A crew member or a resident (no Jira seat) signed in before: their own screens, not the QA capture.
        String mode = getSharedPreferences(MODE_PREFS, MODE_PRIVATE).getString("mode", "qa");
        if (secrets.has() && !"qa".equals(mode)) { openPortal(mode); return; }
        if (secrets.has()) { loadCatalog(); screen = Screen.CAMERA; } else show(Screen.START);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (screen == Screen.CAMERA && !picking) show(Screen.CAMERA); // a picked photo is on its way to the pin screen
        // Back from the browser, where a decision may have been taken: read the list again (at most once a minute).
        if ((screen == Screen.CAMERA || screen == Screen.WAITING || screen == Screen.REPORTS) && SystemClock.uptimeMillis() - waitingAt > 60_000) refreshWaiting();
        if (screen == Screen.REPORTS) refreshReports();
        kickWalk(); // rows left from before, or a Send that waited for signal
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
        ui.removeCallbacks(walkTick);
        walkIo.shutdown();
        vision.execute(() -> { if (hands != null) hands.close(); });
        vision.shutdown();
    }

    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        if (screen != Screen.SIGN_IN) show(screen);
    }

    // ---------- back ----------
    /**
     * Pin: back is Retake. Sent: back is Next defect. A re-check's camera: back to My reports, and its words screen:
     * back to the photo. Camera and sign in: the system's back (leave the app).
     */
    private void goBack() {
        if (publicBack()) return;
        if (screen == Screen.PIN && !sending) retake();
        else if (screen == Screen.RECHECK && !sending && askDanger) { askDanger = false; show(Screen.RECHECK); }
        else if (screen == Screen.RECHECK && !sending) show(Screen.PIN);
        else if (screen == Screen.CAMERA && recheck != null) { recheck = null; show(Screen.REPORTS); }
        else if (screen == Screen.WAITING || screen == Screen.REPORTS || screen == Screen.WALK) show(Screen.CAMERA);
        else if (screen == Screen.SENT) nextDefect();
    }

    /** Public mode, one step back each time; the start screen and the system's back leave the app. */
    private boolean publicBack() {
        if (screen == Screen.SIGN_IN && !secrets.has()) show(Screen.START);
        else if (!publicMode) return false;
        else if (screen == Screen.CAMERA || screen == Screen.P_ZIP) { publicMode = false; show(Screen.START); }
        else if (screen == Screen.P_WORDS && !looking) retake();
        else if (screen == Screen.P_READ && !looking) show(Screen.P_WORDS);
        else if (screen == Screen.P_WARRANTY) show(Screen.P_READ);
        else if (screen == Screen.P_BUILDER || screen == Screen.P_FIXERS) show(Screen.P_WARRANTY);
        return true;
    }

    private boolean ownBack() {
        if (screen == Screen.SIGN_IN) return !secrets.has();
        if (publicMode) return screen != Screen.START;
        return screen == Screen.PIN || screen == Screen.SENT || screen == Screen.WAITING || screen == Screen.REPORTS || screen == Screen.RECHECK || screen == Screen.WALK
                || screen == Screen.CAMERA && recheck != null;
    }

    // Phones below Android 13 only; 13 and later go through handleBack's OnBackInvokedCallback.
    @Override
    @SuppressWarnings("deprecation")
    @android.annotation.SuppressLint("GestureBackNavigation")
    public void onBackPressed() {
        if (ownBack()) goBack(); else super.onBackPressed();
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
        if ((screen == Screen.PIN || screen == Screen.RECHECK || screen == Screen.P_WORDS) && note != null) noteText = note.getText().toString();
        stopListening();
        closeCamera();
        if (s == Screen.START) publicMode = false;
        screen = s;
        frame.removeAllViews();
        statusView = null;
        placeBar = null;
        waitingEntry = null;
        waitingBody = null;
        reportsEntry = null;
        reportsBody = null;
        note = null;
        talk = null;
        lookCard = null;
        walkBody = null;
        walkHead = null;
        walkEntry = null;
        walkSend = null;
        walkSig = null;
        handleBack(ownBack());
        lightBars(s != Screen.CAMERA);
        if (s == Screen.CAMERA) showCamera();
        else if (s == Screen.PIN) showPin();
        else if (s == Screen.SENT) showSent();
        else if (s == Screen.WAITING) showWaiting();
        else if (s == Screen.REPORTS) showReports();
        else if (s == Screen.RECHECK) showRecheck();
        else if (s == Screen.WALK) showWalk();
        else if (s == Screen.START) showStart();
        else if (s == Screen.P_ZIP) showZip();
        else if (s == Screen.P_WORDS) showPublicWords();
        else if (s == Screen.P_READ) showRead();
        else if (s == Screen.P_WARRANTY) showWarranty();
        else if (s == Screen.P_BUILDER) showBuilder();
        else if (s == Screen.P_FIXERS) showFixers();
        frame.requestApplyInsets(); // new views only get the bar sizes on a fresh pass
    }

    // ---------- sign in (once) ----------
    private void showSignIn(String error) {
        screen = Screen.SIGN_IN;
        publicMode = false;
        frame.removeAllViews();
        handleBack(ownBack());
        lightBars(true);
        frame.setBackgroundColor(Ui.BG);
        ScrollView scroll = new ScrollView(this);
        LinearLayout root = column(dp(Ui.GUTTER));
        scroll.addView(root);
        padForBars(scroll);
        frame.addView(scroll);
        frame.requestApplyInsets();
        title(text(root, "Sign in to your Atlassian site once.", 24, Ui.INK));
        text(root, "SmartSnagFix Capture keeps you signed in. Your API token is encrypted on this phone and only sent to your site. Make one at id.atlassian.com, Security, API tokens.", Ui.BODY, Ui.SUBTLE);
        EditText site = field(root, "Site", "your-site.atlassian.net", InputType.TYPE_TEXT_VARIATION_URI, secrets.site());
        EditText email = field(root, "Atlassian email", "you@example.com", InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS, secrets.email());
        EditText token = field(root, "API token", "Paste your API token", InputType.TYPE_TEXT_VARIATION_PASSWORD, "");
        if (error != null) Ui.withMark(text(root, error, Ui.BODY, Ui.INK), Ui.OPEN);
        if (error != null && error.startsWith(PORTAL_ONLY)) {
            // The honest fallback: a portal-only account has no API token, but the portal works in the browser.
            final String site0 = site.getText().toString().trim();
            Button portal = button(root, "Open the portal in the browser", false, 64);
            portal.setOnClickListener(v -> { if (!site0.isEmpty()) openInBrowser(new PortalClient(site0, "", "").portalsUrl()); });
        }
        Button go = button(root, "Sign in", true, 64);
        go.setOnClickListener(v -> {
            String s = site.getText().toString().trim(), e = email.getText().toString().trim(), tk = token.getText().toString().trim();
            if (s.isEmpty() || e.isEmpty() || tk.isEmpty()) { (s.isEmpty() ? site : e.isEmpty() ? email : token).setError("Fill this in."); return; }
            go.setEnabled(false);
            io.execute(() -> {
                try {
                    String mode = detectMode(s, e, tk);
                    secrets.save(s, e, tk);
                    walk = new Walk(getFilesDir(), Walk.account(s, e)); // this account's rows, if it kept any
                    getSharedPreferences(MODE_PREFS, MODE_PRIVATE).edit().putString("mode", mode).apply();
                    runOnUiThread(() -> { if ("qa".equals(mode)) { loadCatalog(); show(Screen.CAMERA); } else openPortal(mode); });
                } catch (Exception ex) {
                    runOnUiThread(() -> showSignIn(ex instanceof java.net.UnknownHostException ? "Can't reach " + s + ". Check the site name and your connection." : ex.getMessage()));
                }
            });
        });
    }

    static final String MODE_PREFS = "handoverlens-mode";
    static final String PORTAL_ONLY = "This account can't sign in with a token.";

    /**
     * Sign-in decides the mode (docs/contractor-phone-contract.md, section 2): staff who can read the SmartSnagFix
     * project's units get the QA capture; anyone else is a portal customer, a crew when a request of theirs carries a job
     * card, else a resident. Throws the words to show when neither the site nor the portal takes the token.
     */
    static String detectMode(String site, String email, String token) throws Exception {
        boolean staff;
        try { new JiraClient(site, email, token).whoami(); staff = true; } catch (java.net.UnknownHostException e) { throw e; } catch (Exception e) { staff = false; }
        if (staff) {
            Units.Catalog cat = null;
            try { cat = new JiraClient(site, email, token).loadUnits(); } catch (Exception ignored) { }
            if (cat != null && cat.fromJira) return "qa";
        }
        java.util.List<PortalClient.Req> mine;
        try { mine = new PortalClient(site, email, token).myRequests(false); }
        catch (JiraClient.HttpError e) {
            if (staff) return "qa"; // a Jira user on a site without a portal: the capture app as before
            throw new Exception(PORTAL_ONLY + " Crews and homeowners need an Atlassian account: ask the site team to convert your portal account, then make an API token. Until then, use the portal in the browser.");
        }
        return modeOf(mine);
    }

    /** A crew when any of their requests carries a SmartSnagFix job card; otherwise a resident. */
    static String modeOf(java.util.List<PortalClient.Req> mine) {
        for (PortalClient.Req r : mine) if (PhoneBlock.readCard(r.description) != null) return "crew";
        return "home";
    }

    private void openPortal(String mode) {
        startActivity(new Intent(this, PortalActivity.class).putExtra(PortalActivity.EXTRA_MODE, mode));
        finish();
    }

    /** Units and rooms come from the SmartSnagFix project in Jira; the demo list is only a fallback. */
    private void loadCatalog() {
        io.execute(() -> {
            Units.Catalog found = null;
            try { found = new JiraClient(secrets.site(), secrets.email(), secrets.token()).loadUnits(); } catch (Exception ignored) { }
            final Units.Catalog cat = found != null ? found : Units.demo();
            runOnUiThread(() -> {
                if (sample) return; // a demo screen keeps its staged unit and room
                catalog = cat;
                catalogNote = cat.fromJira ? "" : "No SmartSnagFix project found: using the built-in Skyline list.";
                refreshPlace();
                refreshWaiting();
                refreshWaitingEntry();
                if (screen == Screen.CAMERA && !publicMode && recheck == null && preview != null && place.unit(catalog) == null) pickPlace();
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
        if (recheck != null) { // a re-check goes to the item's own unit and room: nothing to pick
            placeBar.setText("Re-check " + recheck.key + ", " + recheck.place);
            placeBar.setContentDescription("Re-check of " + recheck.key + ", " + recheck.place);
            return;
        }
        // "Change" only once the list is there to pick from: a link on a loading label promises a menu that isn't.
        if (catalog == null) placeBar.setText(placeWords());
        else {
            android.text.SpannableString w = new android.text.SpannableString(placeWords() + "   Change");
            w.setSpan(new android.text.style.UnderlineSpan(), w.length() - 6, w.length(), 0);
            placeBar.setText(w);
        }
        placeBar.setContentDescription(catalog == null ? placeWords() : placeWords() + ". Change unit and room.");
        if (screen == Screen.CAMERA && statusView != null && idle(status)) setStatus(idleHint());
    }

    private void pickPlace() {
        if (catalog == null) { setStatus("Still loading units."); return; }
        String[] labels = new String[catalog.units.size()];
        for (int i = 0; i < labels.length; i++) labels[i] = catalog.units.get(i).label;
        new AlertDialog.Builder(this).setTitle("Which unit is it?")
                .setItems(labels, (d, i) -> pickRoom(catalog.units.get(i)))
                .setNegativeButton("Cancel", null).show();
    }

    /** Kept out of the way (a long press on the unit bar, then a confirm), so a gloved tap never signs out. */
    private void askSignOut() {
        int left = walk.waiting();
        AlertDialog.Builder b = new AlertDialog.Builder(this).setNegativeButton("Cancel", null);
        if (left == 0) {
            b.setMessage("Sign out of " + secrets.site() + "? You'll need your API token to sign in again.")
                    .setPositiveButton("Sign out", (d, i) -> signOut());
        } else {
            // Rows belong to this account: kept, they go when it signs in again; never under another account.
            b.setMessage("Sign out of " + secrets.site() + "? " + items(left) + " from your walk " + (left == 1 ? "is" : "are") + " still on this phone. Keep them for this account, or discard them.")
                    .setPositiveButton("Keep for this account", (d, i) -> signOut())
                    .setNeutralButton("Discard", (d, i) -> { walk.discard(); walkThumbs.clear(); signOut(); });
        }
        b.show();
    }

    private void signOut() {
        ui.removeCallbacks(walkTick);
        secrets.clear();
        walk = new Walk(getFilesDir(), ""); // signed out: no account, no rows
        closeCamera();
        showSignIn(null);
    }

    private void pickRoom(Units.Unit u) {
        // One walk per unit: another unit ends it, after a review when it has rows.
        if (walk.current() != null && !walk.on(u.id)) {
            int n = walk.count();
            if (n > 0) { askEndWalk(n); return; }
            try { walk.endEmpty(); } catch (Exception ignored) { }
            if (screen == Screen.CAMERA) paintWalkEntry();
        }
        new AlertDialog.Builder(this).setTitle("Which room in " + u.label + "?")
                .setItems(u.rooms, (d, i) -> { place.set(u, u.rooms[i]); refreshPlace(); })
                .setNegativeButton("Cancel", null).show();
    }

    private TextView placeBar(boolean overCamera) {
        TextView t = Ui.strong(text(null, "", Ui.TITLE_S, overCamera ? Ui.ON_STAMP : Ui.INK));
        t.setGravity(overCamera ? Gravity.CENTER : Gravity.CENTER_VERTICAL);
        t.setMinHeight(dp(Ui.ACTION));
        t.setPadding(overCamera ? dp(Ui.GUTTER) : 0, dp(Ui.STEP), overCamera ? dp(Ui.GUTTER) : 0, dp(Ui.STEP));
        t.setBackground(overCamera ? box(Ui.STAMP, 0) : Ui.ruleUnder(this));
        if (recheck == null) { t.setOnClickListener(v -> pickPlace()); Ui.asButton(t); }
        if (overCamera && recheck == null) t.setOnLongClickListener(v -> { askSignOut(); return true; });
        placeBar = t;
        refreshPlace();
        return t;
    }

    // ---------- screen 1: point and speak ----------
    private void showCamera() {
        frame.setBackgroundColor(Ui.CAMERA_BG);
        FrameLayout over = new FrameLayout(this);
        padForBars(over);
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            if (askingCamera) return;
            if (!askedCamera) { askedCamera = askingCamera = true; requestPermissions(new String[]{Manifest.permission.CAMERA}, CAM_PERM); return; }
            frame.setBackgroundColor(Ui.BG);
            lightBars(true);
            LinearLayout col = column(dp(24));
            col.setGravity(Gravity.BOTTOM);
            text(col, "SmartSnagFix needs the camera to photograph punch items. Turn on Camera for this app in Settings.", Ui.TITLE, Ui.INK);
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
        if (!publicMode) over.addView(placeBar(true), top); // public mode has no unit or room
        if (recheck != null && recheck.proofId != null) {
            // The last proof photo, small in a corner, so the same spot can be framed without covering the view.
            View proof = thumbView(recheck.proofId, 96);
            proof.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
            proof.setContentDescription("The last proof photo of " + recheck.key);
            FrameLayout.LayoutParams pl = new FrameLayout.LayoutParams(dp(96), dp(96), Gravity.TOP | Gravity.END);
            pl.topMargin = dp(80);
            pl.rightMargin = dp(12);
            over.addView(proof, pl);
        }

        statusView = text(null, "", Ui.BODY, Ui.ON_STAMP);
        statusView.setGravity(Gravity.CENTER);
        statusView.setPadding(dp(Ui.GUTTER), dp(10), dp(Ui.GUTTER), dp(10));
        statusView.setBackground(box(Ui.STAMP, 0));
        statusView.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        FrameLayout.LayoutParams sl = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        sl.bottomMargin = dp(214);
        sl.leftMargin = sl.rightMargin = dp(16);
        over.addView(statusView, sl);
        setStatus(idle(status) ? idleHint() : status);

        shutter = new Button(this);
        shutter.setBackground(shutterFace(false));
        shutter.setStateListAnimator(null);
        shutter.setContentDescription("Record. Point at the problem and say what is wrong. Tap again to stop.");
        // Hold to record and let go to stop, or tap to start and tap to stop (easier in gloves).
        shutter.setOnTouchListener((v, e) -> {
            if (!v.isEnabled()) return true;
            if (e.getAction() == MotionEvent.ACTION_DOWN) {
                if (recording) stopRecording(); else { shutterDownAt = SystemClock.uptimeMillis(); startRecording(); }
            } else if (e.getAction() == MotionEvent.ACTION_UP && recording && SystemClock.uptimeMillis() - shutterDownAt > 600) stopRecording();
            return true;
        });
        // TalkBack's double tap arrives as a click: start, or stop if recording.
        shutter.setOnClickListener(v -> { if (recording) stopRecording(); else startRecording(); });
        FrameLayout.LayoutParams shl = new FrameLayout.LayoutParams(dp(92), dp(92), Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        shl.bottomMargin = dp(36);
        over.addView(shutter, shl);
        // The shutter's word under it, so the round button is never an icon alone.
        TextView word = Ui.strong(text(null, "Hold to record", Ui.SMALL, Ui.ON_STAMP));
        word.setBackground(box(Ui.STAMP, 0));
        word.setPadding(dp(Ui.STEP), dp(2), dp(Ui.STEP), dp(2));
        word.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        FrameLayout.LayoutParams wl0 = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        wl0.bottomMargin = dp(6);
        over.addView(word, wl0);
        if (recheck != null) {
            // A way out that is seen, beside the system's back: the re-check ends and My reports comes back.
            TextView cancel = entry(() -> { if (!recording && !finishing) { recheck = null; status = ""; show(Screen.REPORTS); refreshReports(); } });
            cancel.setText("Cancel");
            cancel.setPaintFlags(cancel.getPaintFlags() | android.graphics.Paint.UNDERLINE_TEXT_FLAG);
            cancel.setContentDescription("Cancel the re-check of " + recheck.key + " and go back to My reports");
            FrameLayout.LayoutParams cl = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.END);
            cl.bottomMargin = dp(44);
            cl.rightMargin = dp(12);
            over.addView(cancel, cl);
        }

        // Beside the shutter: a photo already taken, from the system Photo Picker (no storage permission).
        TextView pick = entry(() -> { if (!recording && !finishing) { picking = true; startActivityForResultSafely(Shot.pickIntent(), PICK); } });
        pick.setText("Choose from gallery");
        pick.setTextSize(Ui.BODY);
        pick.setPadding(dp(8), dp(8), dp(8), dp(8)); // two lines in the space beside the shutter
        pick.setContentDescription("Choose from gallery. Pick a photo already taken, then tap where the problem is.");
        FrameLayout.LayoutParams pkl = new FrameLayout.LayoutParams(dp(sideWidth()), -2, Gravity.BOTTOM | Gravity.START);
        pkl.bottomMargin = dp(44);
        pkl.leftMargin = dp(12);
        over.addView(pick, pkl);

        // Above the shutter row: the items whose next decision is mine (hidden until the list is read, or if the site
        // has no index yet), and beside it everything I raised. Neither on a re-check: the camera has one job there.
        if (recheck == null && !publicMode) {
            LinearLayout entries = new LinearLayout(this);
            waitingEntry = entry(() -> { show(Screen.WAITING); refreshWaiting(); });
            entries.addView(waitingEntry);
            reportsEntry = entry(() -> { show(Screen.REPORTS); refreshReports(); });
            reportsEntry.setText("My reports");
            reportsEntry.setContentDescription("My reports. Opens the list of what you raised.");
            LinearLayout.LayoutParams rl = new LinearLayout.LayoutParams(-2, -2);
            rl.leftMargin = dp(10);
            entries.addView(reportsEntry, rl);
            FrameLayout.LayoutParams wl = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
            wl.bottomMargin = dp(140);
            over.addView(entries, wl);
            refreshWaitingEntry();
            // Beside the shutter, opposite the gallery: start a walk, or review the one on.
            walkEntry = entry(this::walkEntryTapped);
            walkEntry.setTextSize(Ui.BODY);
            walkEntry.setPadding(dp(8), dp(8), dp(8), dp(8));
            FrameLayout.LayoutParams wk = new FrameLayout.LayoutParams(dp(sideWidth()), -2, Gravity.BOTTOM | Gravity.END);
            wk.bottomMargin = dp(44);
            wk.rightMargin = dp(12);
            over.addView(walkEntry, wk);
            paintWalkEntry();
            if (lookKey != null && walk.current() == null) { // in a walk, each row carries its own read
                FrameLayout.LayoutParams ll = new FrameLayout.LayoutParams(-1, -2, Gravity.TOP);
                ll.topMargin = dp(80);
                ll.leftMargin = ll.rightMargin = dp(16);
                over.addView(lookCard(), ll);
            }
        }
        frame.addView(over, new FrameLayout.LayoutParams(-1, -1));
    }

    /** The width beside the 92 dp shutter on each side, 12 dp from the edge and 8 dp clear of it, at most 140 dp. */
    private int sideWidth() { return Math.min(140, (getResources().getConfiguration().screenWidthDp - 92) / 2 - 20); }

    /** What the camera says while nothing is happening. */
    private String idleHint() {
        if (!publicMode && !catalogNote.isEmpty()) return catalogNote;
        // A read card on the camera says enough; the shutter's own word stays.
        if (!publicMode && lookKey != null && walk != null && walk.current() == null) return "";
        return IDLE;
    }

    static final String IDLE = "Hold the button, point at the problem and say what is wrong.";

    /** Nothing to say but a hint, which is never news worth keeping (so a read card can hide it on the next draw). */
    private boolean idle(String s) { return s.isEmpty() || s.equals(IDLE) || s.equals(catalogNote); }

    /** An entry over the camera on the photo stamp, 56 dp tall. */
    private TextView entry(Runnable open) {
        TextView t = Ui.strong(text(null, "", Ui.TITLE_S, Ui.ON_STAMP));
        t.setGravity(Gravity.CENTER);
        t.setMinHeight(dp(Ui.ACTION));
        t.setPadding(dp(Ui.GUTTER), dp(8), dp(Ui.GUTTER), dp(8));
        t.setBackground(new android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(Ui.PRESS_ON_STAMP), box(Ui.STAMP, 0), null));
        t.setOnClickListener(v -> open.run());
        Ui.asButton(t);
        return t;
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        super.onRequestPermissionsResult(req, perms, res);
        if (req == CAM_PERM) askingCamera = false;
        if (req == CAM_PERM && screen == Screen.CAMERA) show(Screen.CAMERA);
        boolean onCamera = screen == Screen.CAMERA;
        if (req == MIC_PERM && res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED) setStatus(onCamera ? "The microphone is on. Hold the button and speak." : "The microphone is on: hold to talk.");
        else if (req == MIC_PERM) setStatus(onCamera ? "No microphone, so you can type the words after recording." : "No microphone, so type it instead.");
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
            clipSize = pickClip(map.getOutputSizes(MediaRecorder.class));
            previewSize = pickPreview(map.getOutputSizes(SurfaceTexture.class), clipSize);
            vision.execute(this::hands); // load the model while the person frames the shot
            m.openCamera(id, new CameraDevice.StateCallback() {
                @Override public void onOpened(CameraDevice d) { cam = d; startPreview(d, null); }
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

    /** The clip: 720p at most (1280 on the long side), the largest the recorder offers, 16:9 first. */
    static Size pickClip(Size[] sizes) {
        Size best = null;
        for (Size s : sizes) {
            if (Math.max(s.getWidth(), s.getHeight()) > 1280) continue;
            boolean wide = s.getWidth() * 9 == s.getHeight() * 16, bestWide = best != null && best.getWidth() * 9 == best.getHeight() * 16;
            long area = (long) s.getWidth() * s.getHeight(), bestArea = best == null ? -1 : (long) best.getWidth() * best.getHeight();
            if (best == null || wide && !bestWide || wide == bestWide && area > bestArea) best = s;
        }
        return best != null ? best : sizes[sizes.length - 1];
    }

    private static Size pickPreview(Size[] sizes, Size shot) {
        Size best = null;
        for (Size s : sizes) {
            boolean same = (long) s.getWidth() * shot.getHeight() == (long) s.getHeight() * shot.getWidth();
            if (same && Math.max(s.getWidth(), s.getHeight()) <= 1920 && (best == null || s.getWidth() > best.getWidth())) best = s;
        }
        return best != null ? best : sizes[0];
    }

    /** The live preview, and while recording the clip's encoder too (camera2 needs a new session for that). */
    private void startPreview(CameraDevice d, MediaRecorder r) {
        runOnUiThread(() -> {
            if (cam != d || preview == null || !preview.isAvailable()) return;
            if (previewSurface == null) {
                SurfaceTexture st = preview.getSurfaceTexture();
                st.setDefaultBufferSize(previewSize.getWidth(), previewSize.getHeight());
                previewSurface = new Surface(st);
            }
            fitPreview();
            final Surface s = previewSurface;
            if (session != null) { try { session.close(); } catch (Exception ignored) { } session = null; }
            java.util.List<OutputConfiguration> outs = new ArrayList<>();
            outs.add(new OutputConfiguration(s));
            if (r != null) outs.add(new OutputConfiguration(r.getSurface()));
            try {
                d.createCaptureSession(new SessionConfiguration(SessionConfiguration.SESSION_REGULAR, outs, camHandler::post,
                        new CameraCaptureSession.StateCallback() {
                            @Override public void onConfigured(CameraCaptureSession cs) {
                                if (cam != d) { cs.close(); return; }
                                session = cs;
                                try {
                                    CaptureRequest.Builder b = d.createCaptureRequest(r == null ? CameraDevice.TEMPLATE_PREVIEW : CameraDevice.TEMPLATE_RECORD);
                                    b.addTarget(s);
                                    if (r != null) b.addTarget(r.getSurface());
                                    b.set(CaptureRequest.CONTROL_AF_MODE, r == null ? CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE : CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_VIDEO);
                                    cs.setRepeatingRequest(b.build(), null, camHandler);
                                    if (r != null) { r.start(); runOnUiThread(() -> recordingStarted(r)); }
                                } catch (Exception e) { runOnUiThread(() -> { dropRecorder(); if (screen == Screen.CAMERA) setStatus("The camera stopped. Close the app and open it again."); }); }
                            }
                            @Override public void onConfigureFailed(CameraCaptureSession cs) { runOnUiThread(() -> { dropRecorder(); setStatus("The camera couldn't start."); }); }
                        }));
            } catch (Exception e) { dropRecorder(); setStatus("The camera couldn't start: " + e.getMessage()); }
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

    // ---------- point and speak: a short clip, the words, and the frame where the finger points ----------
    /** Hold the button (or tap to start, tap to stop): at most 10 s of video, no sound; the words go to the note. */
    private void startRecording() {
        if (recording || finishing || recorder != null) return;
        if (session == null || cam == null) { setStatus("The camera is starting."); return; }
        // Still loading: record anyway under the place carried from last time; Send checks it against the list.
        if (!publicMode && recheck == null && (catalog == null ? place.savedLabel().isEmpty() : place.room(catalog) == null)) { pickPlace(); return; }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED && !askedMic) {
            // Asked before recording starts: the system's question would stop the camera halfway through a clip.
            askedMic = true;
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, MIC_PERM);
            return;
        }
        shotRotation = (sensorDeg - displayRotation() * 90 + 360) % 360;
        clipFile().delete();
        // The Context constructor is API 31; minSdk is 29, so Android 10 and 11 phones take the old one.
        @SuppressWarnings("deprecation") MediaRecorder r = Build.VERSION.SDK_INT >= 31 ? new MediaRecorder(this) : new MediaRecorder();
        try {
            r.setVideoSource(MediaRecorder.VideoSource.SURFACE);
            r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            r.setOutputFile(clipFile());
            r.setVideoEncoder(MediaRecorder.VideoEncoder.H264);
            r.setVideoSize(clipSize.getWidth(), clipSize.getHeight());
            r.setVideoFrameRate(30);
            r.setVideoEncodingBitRate(3_000_000); // 10 s is about 3.8 MB, under the 5 MB the upload allows
            r.setMaxDuration(Point.MAX_MS);
            r.setOrientationHint(shotRotation);
            r.setOnInfoListener((mr, what, extra) -> { if (what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_DURATION_REACHED) runOnUiThread(this::stopRecording); });
            r.prepare();
        } catch (Exception e) {
            r.release();
            setStatus("Couldn't start recording: " + e.getMessage());
            return;
        }
        recorder = r;
        shutter.setEnabled(false);
        startPreview(cam, r);
    }

    private void recordingStarted(MediaRecorder r) {
        if (recorder != r) return;
        recording = true;
        recStart = SystemClock.uptimeMillis();
        heard.setLength(0);
        synchronized (samples) { samples.clear(); frames.clear(); }
        if (shutter != null) {
            shutter.setEnabled(true);
            shutter.setBackground(shutterFace(true));
            shutter.setContentDescription("Recording, tap to stop.");
        }
        setStatus("Recording. Point at the problem and say what is wrong.");
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED && SpeechRecognizer.isRecognitionAvailable(this)) startListening();
        ui.post(sampler);
    }

    /** About 5 frames a second from the preview, as seen on screen, at the photo's 800 px; the hand is found off the main thread. */
    private final Runnable sampler = new Runnable() {
        @Override public void run() {
            if (!recording || preview == null) return;
            long t = SystemClock.uptimeMillis() - recStart;
            if (t > Point.MAX_MS + 500) { stopRecording(); return; } // the recorder's own limit did not fire
            float s = 800f / Math.max(preview.getWidth(), preview.getHeight());
            Bitmap raw = preview.getBitmap(Math.max(1, Math.round(preview.getWidth() * s)), Math.max(1, Math.round(preview.getHeight() * s)));
            Matrix view = preview.getTransform(null);
            if (raw != null) vision.execute(() -> analyze(t, asSeen(raw, view, s)));
            ui.postDelayed(this, 200);
        }
    };

    /**
     * getBitmap skips the view's own transform (hwui reads the layer back without it), so the frame comes back
     * stretched; draw it through the same matrix the screen uses, so the photo is what the person saw.
     */
    static Bitmap asSeen(Bitmap raw, Matrix view, float s) {
        Bitmap out = Bitmap.createBitmap(raw.getWidth(), raw.getHeight(), Bitmap.Config.ARGB_8888);
        android.graphics.Canvas c = new android.graphics.Canvas(out);
        c.scale(s, s);
        c.concat(view);
        Matrix up = new Matrix();
        up.setScale(1f / s, 1f / s);
        c.drawBitmap(raw, up, new android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG));
        raw.recycle();
        return out;
    }

    private void analyze(long t, Bitmap b) {
        float[] hand = null;
        try {
            com.google.mediapipe.tasks.vision.handlandmarker.HandLandmarker h = hands();
            if (h != null) {
                java.util.List<java.util.List<com.google.mediapipe.tasks.components.containers.NormalizedLandmark>> all =
                        h.detect(new com.google.mediapipe.framework.image.BitmapImageBuilder(b).build()).landmarks();
                if (!all.isEmpty() && all.get(0).size() >= 21) {
                    hand = new float[42];
                    for (int k = 0; k < 21; k++) { hand[2 * k] = all.get(0).get(k).x(); hand[2 * k + 1] = all.get(0).get(k).y(); }
                }
            }
        } catch (Throwable e) { handsBroken = true; android.util.Log.w("SmartSnagFix", "hand landmarker failed", e); } // no finger found: the person taps, as before
        int w = 160, hgt = Math.max(1, Math.round(160f * b.getHeight() / b.getWidth()));
        Bitmap small = Bitmap.createScaledBitmap(b, w, hgt, true);
        int[] px = new int[w * hgt];
        small.getPixels(px, 0, w, 0, 0, w, hgt);
        for (int i = 0; i < px.length; i++) px[i] = (((px[i] >> 16) & 255) * 299 + ((px[i] >> 8) & 255) * 587 + (px[i] & 255) * 114) / 1000;
        byte[] jpg = jpeg(b);
        synchronized (samples) { samples.add(new Point.Sample(t, hand, Point.sharpness(px, w, hgt))); frames.add(jpg); }
    }

    /** MediaPipe's hand landmarker, made once on the vision thread; null when it cannot run on this phone. */
    private com.google.mediapipe.tasks.vision.handlandmarker.HandLandmarker hands() {
        if (hands != null || handsBroken) return hands;
        try {
            hands = com.google.mediapipe.tasks.vision.handlandmarker.HandLandmarker.createFromOptions(this,
                    com.google.mediapipe.tasks.vision.handlandmarker.HandLandmarker.HandLandmarkerOptions.builder()
                            .setBaseOptions(com.google.mediapipe.tasks.core.BaseOptions.builder().setModelAssetPath("hand_landmarker.task").build())
                            .setRunningMode(com.google.mediapipe.tasks.vision.core.RunningMode.IMAGE).setNumHands(1).build());
            android.util.Log.i("SmartSnagFix", "hand landmarker loaded");
        } catch (Throwable e) { handsBroken = true; android.util.Log.w("SmartSnagFix", "hand landmarker could not start", e); }
        return hands;
    }

    private void stopRecording() {
        if (!recording) return;
        recording = false;
        finishing = true;
        ui.removeCallbacks(sampler);
        boolean kept = true;
        try { recorder.stop(); } catch (RuntimeException e) { kept = false; } // under a second: no clip, the frames still count
        recorder.release();
        recorder = null;
        if (!kept) clipFile().delete();
        if (shutter != null) { shutter.setEnabled(false); shutter.setBackground(shutterFace(false)); }
        setStatus("Finding where you pointed.");
        speechDone = !listening;
        framesDone = false;
        stopListeningSoon();
        vision.execute(() -> {
            java.util.List<Point.Sample> s;
            java.util.List<byte[]> f;
            synchronized (samples) { s = new ArrayList<>(samples); f = new ArrayList<>(frames); }
            Point.Choice c = Point.choose(s);
            byte[] photo = c == null ? null : f.get(c.index);
            Bitmap b = photo == null ? null : BitmapFactory.decodeByteArray(photo, 0, photo.length);
            runOnUiThread(() -> {
                chosen = c;
                chosenJpeg = photo;
                chosenBmp = b;
                framesDone = true;
                finishClip();
            });
        });
        ui.postDelayed(() -> { speechDone = true; finishClip(); }, 2500); // the last words, if the recognizer is slow
    }

    /** Both the frame and the words are in: the pin screen, with the mark where the finger pointed. */
    private void finishClip() {
        if (!finishing || !framesDone || !speechDone) return;
        finishing = false;
        if (chosen == null) {
            clipFile().delete();
            if (shutter != null) shutter.setEnabled(true);
            if (cam != null) startPreview(cam, null); // the recording session's encoder is gone
            setStatus("Nothing was recorded. Hold the button a little longer.");
            return;
        }
        if (walking()) {
            // No pin screen and no wait: the row is added, and the camera is ready for the next one.
            clipFile().delete(); // no clip goes in a walk
            if (shutter != null) shutter.setEnabled(true);
            if (cam != null) startPreview(cam, null);
            addToWalk(chosenJpeg, chosenBmp, chosen.found ? chosen.px : 0.5, chosen.found ? chosen.py : 0.5, chosen.found, heard.toString().trim(), false, null);
            return;
        }
        jpeg = chosenJpeg;
        bmp = chosenBmp;
        fromGallery = false;
        pickedAt = null;
        px = chosen.px;
        py = chosen.py;
        pointFound = chosen.found;
        noteText = heard.toString().trim();
        status = chosen.found ? "" : "The app did not see a pointing finger, so tap where the problem is.";
        verdict = null;
        hazard = null;
        read = null;
        answers.clear();
        fixerList = null;
        lookError = null;
        show(publicMode ? Screen.P_WORDS : Screen.PIN);
    }

    /** Leaving the camera mid-clip: stop and drop it. */
    private void dropRecorder() {
        ui.removeCallbacks(sampler);
        if (recorder != null) {
            try { if (recording) recorder.stop(); } catch (RuntimeException ignored) { }
            recorder.release();
            recorder = null;
            clipFile().delete();
        }
        recording = false;
        if (shutter != null) { shutter.setEnabled(true); shutter.setBackground(shutterFace(false)); }
    }

    /** In the app's cache: never in the gallery, and deleted after the upload or on Retake. */
    private java.io.File clipFile() { return new java.io.File(getCacheDir(), "clip.mp4"); }

    /** The round button: a light ring and dot, the dot brick red while recording. */
    private LayerDrawable shutterFace(boolean rec) {
        GradientDrawable ring = new GradientDrawable();
        ring.setShape(GradientDrawable.OVAL);
        ring.setStroke(dp(5), Ui.PHOTO_EDGE);
        GradientDrawable dot = new GradientDrawable();
        dot.setShape(GradientDrawable.OVAL);
        dot.setColor(rec ? Ui.PHOTO_PIN : Ui.PHOTO_EDGE);
        LayerDrawable face = new LayerDrawable(new android.graphics.drawable.Drawable[]{ring, dot});
        face.setLayerInset(1, dp(rec ? 22 : 10), dp(rec ? 22 : 10), dp(rec ? 22 : 10), dp(rec ? 22 : 10));
        return face;
    }

    private void closeCamera() {
        dropRecorder();
        if (session != null) { try { session.close(); } catch (Exception ignored) { } session = null; }
        if (cam != null) { cam.close(); cam = null; }
        if (previewSurface != null) { previewSurface.release(); previewSurface = null; }
        preview = null;
        shutter = null;
    }

    /**
     * JPEG under 160 KB, so SmartSnagFix can fingerprint and keep it. Encoded fresh from pixels, so it carries no EXIF
     * and no GPS.
     */
    static byte[] jpeg(Bitmap b) {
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
        LinearLayout col = recheck != null ? withPhoto(photo, title(text(null, "Is it still fixed?", 24, Ui.INK)), placeBar(false)) : withPhoto(photo, placeBar(false));
        pickedLine(col);
        if (recheck != null) { verdictButtons(col, photo); return; }
        text(col, px < 0 ? "Tap the photo where the problem is." : "The mark is where you pointed. Drag it if it is off.", Ui.SMALL, Ui.SUBTLE);
        noteAndTalk(col, "What is wrong", "For example: cracked tile by the sink", "Say what is wrong");

        LinearLayout row = new LinearLayout(this);
        LinearLayout.LayoutParams rl = new LinearLayout.LayoutParams(-1, -2);
        rl.topMargin = dp(10);
        col.addView(row, rl);
        Button again = button(null, "Retake", false, 64);
        again.setContentDescription("Retake the photo");
        again.setOnClickListener(v -> { if (!sending) retake(); });
        row.addView(again, new LinearLayout.LayoutParams(0, dp(64), 1));
        Button send = button(null, sending ? "Sending" : "Send the item", true, 64);
        send.setEnabled(!sending);
        send.setContentDescription("Send the item to SmartSnagFix");
        send.setOnClickListener(v -> send(send));
        LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(0, dp(64), 2);
        sp.leftMargin = dp(10);
        row.addView(send, sp);
    }

    /** A re-check's pin screen: mark the spot, then one of two big answers (Retake stays small, above them). */
    private void verdictButtons(LinearLayout col, PinImageView photo) {
        photo.setContentDescription(px < 0 ? "Photo: tap where it is still wrong." : "Photo with the spot marked. Tap again to move the mark.");
        text(col, px < 0 ? "Tap the photo where it is still wrong." : "The mark is where you pointed. Drag it if it is off.", Ui.SMALL, Ui.SUBTLE);
        statusView = text(col, "", 16, Ui.OPEN_TEXT);
        statusView.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        setStatus(status);
        Button again = button(col, "Retake", false, 56);
        again.setContentDescription("Retake the photo");
        again.setOnClickListener(v -> retake());
        LinearLayout row = new LinearLayout(this);
        LinearLayout.LayoutParams rl = new LinearLayout.LayoutParams(-1, -2);
        rl.topMargin = dp(10);
        col.addView(row, rl);
        Button not = button(null, "Not fixed", false, 72);
        Ui.outline(not);
        not.setContentDescription("Not fixed. Next, say what is still wrong.");
        not.setOnClickListener(v -> {
            if (px < 0) { setStatus("Tap the photo where it is still wrong."); return; }
            verdict = "not_fixed";
            status = "";
            askDanger = false;
            show(Screen.RECHECK);
        });
        row.addView(not, new LinearLayout.LayoutParams(0, dp(72), 1));
        Button still = button(null, "Still fixed", false, 72);
        Ui.outline(still);
        still.setContentDescription("Still fixed. Next, say what you checked.");
        still.setOnClickListener(v -> { verdict = "still_fixed"; status = ""; askDanger = false; show(Screen.RECHECK); });
        LinearLayout.LayoutParams sl = new LinearLayout.LayoutParams(0, dp(72), 1);
        sl.leftMargin = dp(10);
        row.addView(still, sl);
    }

    /** A re-check's last screens: the words, then (Not fixed only) whether it is dangerous right now, then Send. */
    private void showRecheck() {
        boolean not = "not_fixed".equals(verdict);
        PinImageView photo = new PinImageView(this);
        photo.pinnable = false;
        photo.setImageBitmap(bmp);
        photo.px = px;
        photo.py = py;
        photo.setContentDescription(px < 0 ? "The re-check photo" : "The re-check photo, with the spot marked");
        boolean danger = not && askDanger;
        LinearLayout col = withPhoto(photo, title(text(null, danger ? "Is it dangerous right now?" : not ? "What is still wrong?" : "What did you check?", 24, Ui.INK)), placeBar(false));
        if (danger) {
            dangerQuestion(col);
            statusView = text(col, "", 16, Ui.OPEN_TEXT);
            statusView.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
            setStatus(status);
        } else {
            noteAndTalk(col, null,
                    not ? "For example: the joint by the drain is still open" : "For example: the joint is dry and sealed", not ? "Say what is still wrong" : "Say what you checked");
        }
        if (not && !danger) {
            Button next = button(col, "Next", true, 64);
            next.setContentDescription("Next: is it dangerous right now?");
            next.setOnClickListener(v -> {
                String need = Flow.recheckGate(true, false, note.getText().toString(), hazard);
                if (need != null) { setStatus(need); return; }
                status = "";
                askDanger = true;
                show(Screen.RECHECK);
            });
            return;
        }

        Button send = button(col, sending ? "Sending" : "Send the re-check", true, 64);
        send.setEnabled(!sending);
        send.setContentDescription("Send the re-check of " + recheck.key);
        send.setOnClickListener(v -> send(send));
    }

    /** Only for Not fixed: a still fixed item is not a hazard. */
    private void dangerQuestion(LinearLayout col) {
        LinearLayout yn = new LinearLayout(this);
        col.addView(yn, new LinearLayout.LayoutParams(-1, -2));
        Button yes = button(null, "Yes", false, 64), no = button(null, "No", false, 64);
        Runnable paint = () -> {
            for (Button b : new Button[]{yes, no}) {
                boolean on = hazard != null && hazard == (b == yes);
                Ui.choice(b, on);
                b.setContentDescription((b == yes ? "Yes, it is dangerous right now" : "No, it is not dangerous right now") + (on ? ", selected" : ""));
            }
        };
        yes.setOnClickListener(v -> { hazard = true; paint.run(); });
        no.setOnClickListener(v -> { hazard = false; paint.run(); });
        paint.run();
        yn.addView(yes, new LinearLayout.LayoutParams(0, dp(64), 1));
        LinearLayout.LayoutParams nl = new LinearLayout.LayoutParams(0, dp(64), 1);
        nl.leftMargin = dp(10);
        yn.addView(no, nl);
    }

    /** The words box with Hold to talk under it, and the status line between them. */
    private void noteAndTalk(LinearLayout col, String labelText, String hint, String sayWhat) {
        note = new EditText(this);
        note.setId(View.generateViewId());
        if (labelText != null) label(col, labelText, note); // null when the screen's title already asks it; the hint stays
        note.setHint(hint);
        Ui.field(note);
        note.setMaxLines(3);
        note.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        note.setText(noteText);
        col.addView(note, new LinearLayout.LayoutParams(-1, -2));

        statusView = text(col, "", 16, Ui.OPEN_TEXT);
        statusView.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        setStatus(status);

        talk = button(col, "Hold to talk", false, 64);
        Ui.outline(talk);
        talk.setContentDescription("Hold to talk. " + sayWhat + ". Double tap to start or stop.");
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
    }

    /** A picked photo takes the clip's place: made ready off the main thread, then pinned by a tap like an unpointed clip. */
    private void usePicked(Uri u) {
        io.execute(() -> {
            Object[] p = Shot.picked(getContentResolver(), u);
            runOnUiThread(() -> {
                picking = false;
                if (p == null) { status = "That photo could not be read. Choose another or take one."; if (screen == Screen.CAMERA) show(Screen.CAMERA); return; }
                clipFile().delete(); // no clip goes with a picked photo
                if (walking()) {
                    byte[] got = (byte[]) p[0];
                    addToWalk(got, BitmapFactory.decodeByteArray(got, 0, got.length), 0.5, 0.5, false, "", true, (String) p[1]);
                    if (screen == Screen.CAMERA) show(Screen.CAMERA);
                    return;
                }
                jpeg = (byte[]) p[0];
                bmp = BitmapFactory.decodeByteArray(jpeg, 0, jpeg.length);
                fromGallery = true;
                pickedAt = (String) p[1];
                px = py = -1;
                pointFound = false;
                noteText = "";
                status = "";
                verdict = null;
                hazard = null;
                read = null;
                answers.clear();
                fixerList = null;
                lookError = null;
                show(publicMode ? Screen.P_WORDS : Screen.PIN);
            });
        });
    }

    /** Under a picked photo: when it was taken, from the photo itself. */
    private void pickedLine(LinearLayout col) {
        if (fromGallery) text(col, Picked.words(pickedAt, java.time.ZoneId.systemDefault()), 15, Ui.SUBTLE).setGravity(Gravity.CENTER);
    }

    private void startActivityForResultSafely(Intent i, int req) {
        try { startActivityForResult(i, req); } catch (Exception e) { picking = false; setStatus("No photo picker opens on this phone. Take the photo instead."); }
    }

    private void retake() {
        clipFile().delete();
        PhotoProvider.file(this).delete();
        jpeg = null;
        bmp = null;
        fromGallery = false;
        pickedAt = null;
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
                    if (recording) startListening(); // a pause mid-clip: keep listening
                    else if (finishing) { speechDone = true; finishClip(); }
                }
                @Override public void onError(int e) {
                    listeningDone();
                    if (recording) { startListening(); return; }
                    if (finishing) { speechDone = true; finishClip(); return; }
                    setStatus(e == SpeechRecognizer.ERROR_NO_MATCH || e == SpeechRecognizer.ERROR_SPEECH_TIMEOUT ? "Didn't catch that. Hold to talk and try again, or type it."
                            : e == SpeechRecognizer.ERROR_NETWORK || e == SpeechRecognizer.ERROR_NETWORK_TIMEOUT ? "Talking needs a signal here. Type it instead."
                            : "Couldn't listen, so type it instead.");
                }
                @Override public void onReadyForSpeech(Bundle p) { }
                @Override public void onBeginningOfSpeech() { }
                @Override public void onRmsChanged(float v) { }
                @Override public void onBufferReceived(byte[] b) { }
                @Override public void onEndOfSpeech() { }
                @Override public void onPartialResults(Bundle p) {
                    ArrayList<String> said = p.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    if (recording && said != null && !said.isEmpty() && !said.get(0).isEmpty()) setStatus((heard + " " + said.get(0)).trim());
                }
                @Override public void onEvent(int t, Bundle p) { }
            });
        }
        listening = true;
        if (!recording) setStatus("");
        if (talk != null) { talk.setText("Listening, let go when done."); flat(talk, true); }
        rec.startListening(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, recording)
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
        if (note == null) { // still on the camera: the words wait for the note
            heard.append(heard.length() == 0 ? "" : " ").append(words);
            if (recording) setStatus(heard.toString());
            return;
        }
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
        if (req == PICK) {
            if (res == RESULT_OK && data != null && data.getData() != null) usePicked(data.getData());
            else picking = false;
            return;
        }
        if (req == LOOK_ANSWER) {
            ArrayList<String> said = res == RESULT_OK && data != null ? data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS) : null;
            if (said != null && !said.isEmpty()) sendLookAnswer(said.get(0));
            else typeLookAnswer(); // not heard, or a loud site: type it instead, as on the iPhone
            return;
        }
        if (req == SPEECH && res == RESULT_OK && data != null) {
            ArrayList<String> said = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (said != null && !said.isEmpty()) addWords(said.get(0));
        }
    }

    private void send(Button send) {
        // On the danger screen the words were kept when the words screen closed.
        String text = (screen == Screen.RECHECK && askDanger ? noteText : note.getText().toString()).trim();
        final String where, words;
        final org.json.JSONObject prop;
        final Reports.Row of = recheck;
        try {
            if (of == null) {
                Units.Unit u = place.unit(catalog);
                String room = place.room(catalog);
                if (u == null || room == null) { pickPlace(); return; }
                if (px < 0) { setStatus("Tap the photo where the problem is."); return; }
                if (text.length() < 5) { setStatus("Say or type what's wrong, in a few words."); return; }
                where = u.label + ", " + room;
                words = text;
                prop = JiraClient.capture(u.id, room, text, px, py).put("pointFound", pointFound);
            } else {
                boolean not = "not_fixed".equals(verdict);
                String need = Flow.recheckGate(not, true, text, hazard);
                if (need != null) { setStatus(need); return; }
                if (catalog == null || !catalog.fromJira) { setStatus("Your site is still loading, so try again."); return; }
                where = of.place;
                words = "Re-check of " + of.key + (not ? ", not fixed. " : ", still fixed. ") + text;
                org.json.JSONObject c = JiraClient.capture(of.unitId, of.room, text, px, py);
                if (px < 0) { c.remove("pointX"); c.remove("pointY"); } // Still fixed needs no mark
                prop = Reports.recheck(c.put("pointFound", pointFound), catalog.projectKey, of.key, verdict, not && hazard);
            }
        } catch (Exception e) {
            setStatus("Not sent: " + e.getMessage());
            return;
        }
        if (jpeg == null) { retake(); return; }
        noteText = text;
        sending = true;
        send.setEnabled(false);
        send.setText("Sending");
        setStatus("");
        final String project = catalog.projectKey;
        final byte[] photo = jpeg;
        final boolean danger = "not_fixed".equals(verdict) && hazard != null && hazard;
        final java.io.File clip = clipFile();
        final byte[] crop = Look.crop(bmp, px, py);
        final String picked = fromGallery ? Picked.words(pickedAt, java.time.ZoneId.systemDefault()) : null;
        if (fromGallery) {
            try { prop.put("picked", true); if (pickedAt != null) prop.put("capturedAt", pickedAt); } catch (Exception ignored) { }
        }
        io.execute(() -> {
            try {
                JiraClient j = new JiraClient(secrets.site(), secrets.email(), secrets.token());
                boolean big = clip.length() > JiraClient.CLIP_MAX;
                String foot = big ? "Captured on the SmartSnagFix Capture app. The clip was over 5 MB, so it was not attached." : picked == null ? null : "Captured on the SmartSnagFix Capture app.";
                String key = j.raise(project, where, prop, words, picked == null ? foot : foot + " " + picked);
                // The crop goes first: the photo read starts as soon as it lands (a failed crop only means the server cuts its own).
                if (crop != null) { try { j.attach(key, crop, "crop.jpg", "image/jpeg"); } catch (Exception ignored) { } }
                j.attach(key, photo, "capture.jpg", "image/jpeg");
                if (clip.length() > 0 && !big) {
                    // The photo and words are in; a clip that fails to upload must not send the item twice.
                    try { j.attach(key, java.nio.file.Files.readAllBytes(clip.toPath()), "clip.mp4", "video/mp4"); } catch (Exception ignored) { }
                }
                clip.delete();
                runOnUiThread(() -> {
                    sending = false;
                    sentKey = key;
                    sentAt = java.time.Instant.now().toString();
                    sentUrl = j.browseUrl(key);
                    sentPlace = where;
                    sentRecheckOf = of == null ? null : of.key;
                    sentHazard = of != null && danger;
                    if (of == null) {
                        // Straight back to the camera, same unit and room; the read arrives as a card there.
                        startLook(key);
                        retake();
                        return;
                    }
                    recheck = null;
                    show(Screen.SENT);
                });
            } catch (Exception e) {
                // Nothing is lost: the photo, mark and words stay on this screen, and Send tries again.
                runOnUiThread(() -> {
                    sending = false;
                    status = "Not sent: " + (e instanceof java.io.IOException ? "no connection." : e.getMessage()) + " Press Send to try again.";
                    if (screen == Screen.PIN || screen == Screen.RECHECK) show(screen);
                });
            }
        });
    }

    // ---------- screen 3: sent ----------
    private void showSent() {
        if (sentRecheckOf != null) { showRecheckSent(); return; }
        TextView t = title(text(null, sentTitle(sentKey), 24, Ui.INK));
        PinImageView photo = new PinImageView(this);
        photo.pinnable = false;
        photo.setImageBitmap(bmp);
        photo.px = px;
        photo.py = py;
        photo.setContentDescription("The photo, with the defect marked");
        LinearLayout col = withPhoto(Ui.stamped(this, photo, sentStamp()), t, text(null, sentPlace, 16, Ui.SUBTLE));
        TextView n = text(col, noteText, Ui.BODY, Ui.INK);
        n.setMaxLines(3);
        Button ask = button(col, "Ask SmartSnagFix", false, 64);
        ask.setContentDescription("Ask SmartSnagFix about " + sentKey + ". Opens it in the browser.");
        final String url = sentUrl;
        ask.setOnClickListener(v -> openInBrowser(url));
        Button next = button(col, "Next punch item", true, 72);
        next.setContentDescription("Next punch item, in the same unit and room");
        next.setOnClickListener(v -> nextDefect());
    }

    /** The server decides what a re-check does; the phone only says it arrived (and, when dangerous, what to do now). */
    private void showRecheckSent() {
        TextView t = title(text(null, recheckSentTitle(sentRecheckOf), 24, Ui.INK));
        PinImageView photo = new PinImageView(this);
        photo.pinnable = false;
        photo.setImageBitmap(bmp);
        photo.px = px;
        photo.py = py;
        photo.setContentDescription("The re-check photo");
        String saved = sentTitle(sentKey).equals("Sending") ? sentPlace : "Saved as " + sentKey + " in " + sentPlace + ".";
        LinearLayout col = withPhoto(Ui.stamped(this, photo, sentStamp()), t, text(null, saved, 16, Ui.SUBTLE));
        if (sentHazard) {
            TextView d = Ui.marked(this, col, "Make it safe now. Call your site lead.", Ui.OPEN, Ui.TITLE_S);
            d.setTextColor(Ui.OPEN_TEXT);
        }
        Button ask = button(col, "Ask SmartSnagFix", false, 64);
        ask.setContentDescription("Ask SmartSnagFix about " + sentKey + ". Opens it in the browser.");
        final String url = sentUrl;
        ask.setOnClickListener(v -> openInBrowser(url));
        Button back = button(col, "My reports", true, 72);
        back.setContentDescription("Back to My reports");
        back.setOnClickListener(v -> { sentRecheckOf = null; show(Screen.REPORTS); refreshReports(); });
    }

    /** The sent photo's stamp: when it was sent and by whom (the name before the @; a demo name in samples). */
    private String sentStamp() {
        String who = sample ? "Dana Ortiz" : "";
        if (!sample && secrets.email() != null) { int i = secrets.email().indexOf('@'); if (i > 0) who = secrets.email().substring(0, i); }
        String at = Ui.when(sentAt);
        return at.isEmpty() ? who : who.isEmpty() ? at : at + ", " + who;
    }

    static String recheckSentTitle(String of) { return "Your re-check is sent. " + of + " will be checked again."; }

    private void nextDefect() {
        if (sentRecheckOf != null) { sentRecheckOf = null; show(Screen.REPORTS); refreshReports(); return; }
        retake();
    }

    // ---------- walk mode (docs/photo-look-contract.md, section 9) ----------
    /** A walk is on and this is a plain capture (never a re-check or public mode). */
    private boolean walking() { return !publicMode && recheck == null && walk.current() != null; }

    private static String items(int n) { return n + (n == 1 ? " item" : " items"); }

    /** The entry beside the shutter: start a walk, or review the one on. */
    private void paintWalkEntry() {
        if (walkEntry == null) return;
        org.json.JSONObject cur = walk.current();
        if (cur == null) {
            walkEntry.setText("Start a walk");
            walkEntry.setContentDescription("Start a walk. Each capture becomes a row at once, and you send them all at the end.");
        } else {
            int n = walk.count();
            walkEntry.setText("Review the walk: " + items(n));
            walkEntry.setContentDescription("Review the walk of " + cur.optString("unitLabel") + ": " + items(n) + ".");
        }
    }

    private void walkEntryTapped() {
        if (recording || finishing) return;
        if (walk.current() != null) { status = ""; show(Screen.WALK); return; }
        if (catalog == null) { setStatus("Still loading units."); return; }
        Units.Unit u = place.unit(catalog);
        if (u == null || place.room(catalog) == null) { pickPlace(); return; }
        try { walk.start(catalog.projectKey, u.id, u.label); } catch (Exception e) { setStatus("The walk could not start, so try again."); return; }
        paintWalkEntry();
        setStatus("Walk of " + u.label + " started.");
    }

    /** Another unit was picked during a walk with rows: review them first. */
    private void askEndWalk(int n) {
        org.json.JSONObject cur = walk.current();
        new AlertDialog.Builder(this).setMessage("End the walk of " + (cur == null ? "this unit" : cur.optString("unitLabel")) + "? Review its " + items(n) + " first.")
                .setPositiveButton("Review the walk", (d, i) -> { status = ""; show(Screen.WALK); })
                .setNegativeButton("Cancel", null).show();
    }

    /** A capture becomes a row at once; the crop and the files are made beside the camera, then the upload starts. */
    private void addToWalk(byte[] photo, Bitmap b, double x, double y, boolean found, String words, boolean picked, String pickedAt) {
        org.json.JSONObject cur = walk.current();
        if (cur == null || photo == null) return;
        String r = catalog == null ? null : place.room(catalog);
        final String room = r != null ? r : place.savedRoom();
        final String footer = "Captured on the SmartSnagFix Capture app in a walk of " + cur.optString("unitLabel") + "."
                + (picked ? " " + Picked.words(pickedAt, java.time.ZoneId.systemDefault()) : "");
        vision.execute(() -> {
            org.json.JSONObject row = null;
            try { row = walk.add(room, words, x, y, found, picked, pickedAt, footer, photo, Look.crop(b, x, y)); } catch (Exception ignored) { }
            final org.json.JSONObject added = row;
            runOnUiThread(() -> {
                if (added == null) { setStatus("That one was not added, so try again."); return; }
                setStatus("Added item " + added.optInt("n") + " in " + room + ".");
                paintWalkEntry();
                kickWalk();
            });
        });
    }

    /**
     * One background pass: upload, finish a sent walk, read the photos. Again in 1.5 s while a read is on, in 20 s
     * while something waits for signal; a refused row waits for the next capture, edit or return to the app.
     */
    private void kickWalk() {
        if (walk == null || sample || publicMode || !secrets.has()) return;
        if (walkRunning) { walkAgain = true; return; }
        walkRunning = true;
        walkAgain = false;
        ui.removeCallbacks(walkTick);
        walkIo.execute(() -> {
            Walk.Pass p = null;
            boolean reading = false, left = false;
            try {
                JiraClient j = client();
                p = walk.work(j);
                reading = !p.offline && walk.pollLooks(j, System.currentTimeMillis());
                left = walk.pending();
            } catch (Exception ignored) { }
            final Walk.Pass pass = p;
            final boolean more = reading, waiting = left;
            runOnUiThread(() -> {
                walkRunning = false;
                if (isDestroyed()) return;
                if (pass != null && pass.signIn) { showSignIn("Sign in again: your site did not accept the saved API token."); return; }
                walkOffline = pass == null || pass.offline;
                if (pass != null && !pass.finished.isEmpty()) {
                    String done = pass.finished.get(pass.finished.size() - 1);
                    if (screen == Screen.CAMERA) setStatus(done); else status = done;
                }
                if (screen == Screen.WALK) fillWalk();
                else if (screen == Screen.CAMERA) paintWalkEntry();
                if (walkAgain) { kickWalk(); return; }
                long wait = walkOffline && waiting ? 20_000 : more ? 1_500 : waiting ? 20_000 : -1;
                if (wait > 0) ui.postDelayed(walkTick, wait);
            });
        });
    }

    /** A small copy of a row's photo, from memory or its file. */
    private Bitmap walkThumb(String id) {
        Bitmap b = walkThumbs.get(id);
        if (b != null) return b;
        byte[] j = walk.photo(id);
        if (j == null) return null;
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inSampleSize = 4;
        b = BitmapFactory.decodeByteArray(j, 0, j.length, o);
        if (b != null) walkThumbs.put(id, b);
        return b;
    }

    /** Review the walk: every row, then the one action, Send N items. Back returns to the camera, still in the walk. */
    private void showWalk() {
        if (walk.current() == null) { show(Screen.CAMERA); return; }
        if (idle(status)) status = ""; // the camera's hint is not this screen's news
        frame.setBackgroundColor(Ui.BG);
        LinearLayout outer = column(dp(16));
        padForBars(outer);
        frame.addView(outer, new FrameLayout.LayoutParams(-1, -1));
        LinearLayout head = new LinearLayout(this);
        head.setGravity(Gravity.CENTER_VERTICAL);
        outer.addView(head, new LinearLayout.LayoutParams(-1, -2));
        Button back = button(null, "Camera", false, 56);
        back.setContentDescription("Camera, back to it, still in the walk");
        back.setPadding(0, 0, dp(Ui.GUTTER), 0);
        back.setOnClickListener(v -> show(Screen.CAMERA));
        head.addView(back, new LinearLayout.LayoutParams(-2, dp(56)));
        title(text(outer, "Review the walk", 24, Ui.INK));
        walkHead = text(outer, "", Ui.BODY, Ui.SUBTLE);
        ScrollView scroll = new ScrollView(this);
        walkBody = column(0);
        scroll.addView(walkBody);
        outer.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
        statusView = text(outer, "", 16, Ui.OPEN_TEXT);
        statusView.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        setStatus(status);
        walkSend = button(outer, "", true, 64);
        walkSend.setOnClickListener(v -> sendWalk());
        fillWalk();
    }

    /** The rows, drawn again only when something on them changed (a read polled every 1.5 s must not reset TalkBack). */
    private void fillWalk() {
        if (walkBody == null) return;
        org.json.JSONObject cur = walk.current();
        if (cur == null) { show(Screen.CAMERA); return; }
        java.util.List<org.json.JSONObject> rows = walk.rows();
        long now = System.currentTimeMillis();
        StringBuilder sig = new StringBuilder(walkOffline ? "off" : "on");
        for (org.json.JSONObject r : rows) sig.append('|').append(walkLine(r, now)).append(r.optString("text")).append(r.optString("severity"));
        if (sig.toString().equals(walkSig)) return;
        walkSig = sig.toString();
        walkBody.removeAllViews();
        walkHead.setText(items(rows.size()) + " in " + cur.optString("unitLabel") + ".");
        if (rows.isEmpty()) text(walkBody, "Point and speak at a problem to add it here.", Ui.BODY, Ui.SUBTLE);
        for (org.json.JSONObject r : rows) walkBody.addView(walkRow(r, now), new LinearLayout.LayoutParams(-1, -2));
        walkSend.setText(rows.isEmpty() ? "End the walk" : "Send " + items(rows.size()));
        walkSend.setContentDescription(rows.isEmpty() ? "End the walk of " + cur.optString("unitLabel") : "Send " + items(rows.size()) + " for " + cur.optString("unitLabel"));
    }

    /** Under the words: the photo read as section 5 words it, or where the row is on its way. */
    private String walkLine(org.json.JSONObject r, long now) {
        String key = r.optString("key"), error = r.optString("error");
        if (!error.isEmpty()) return "Not sent: " + error;
        if (key.isEmpty()) return !Walk.hasWords(r) ? "" : walkOffline ? "Kept on this phone until there is signal." : "Sending the photo.";
        org.json.JSONObject look = r.optJSONObject("look");
        if (look == null && r.optBoolean("lookDone")) return key + ": Saved, with no photo read.";
        return Look.card(key, look, now);
    }

    private View walkRow(org.json.JSONObject r, long now) {
        final String id = r.optString("id");
        final int n = r.optInt("n");
        boolean hazard = Walk.hazard(r), words = Walk.hasWords(r);
        LinearLayout row = column(0);
        row.setPadding(0, dp(12), 0, dp(12));
        row.setBackground(ruleUnder());
        LinearLayout top = new LinearLayout(this);
        row.addView(top, new LinearLayout.LayoutParams(-1, -2));
        PinImageView pic = new PinImageView(this);
        pic.pinnable = false;
        pic.setImageBitmap(walkThumb(id));
        pic.px = r.optDouble("px");
        pic.py = r.optDouble("py");
        pic.label = String.valueOf(n);
        pic.setBackgroundColor(Ui.SUNKEN);
        pic.setContentDescription("Item " + n + " photo, marked where you pointed");
        top.addView(pic, new LinearLayout.LayoutParams(dp(104), dp(104)));
        LinearLayout mid = column(0);
        LinearLayout.LayoutParams ml = new LinearLayout.LayoutParams(0, -2, 1);
        ml.leftMargin = dp(12);
        top.addView(mid, ml);
        TextView where = text(mid, "Item " + n + ", " + r.optString("room"), Ui.SMALL, Ui.SUBTLE);
        where.setTypeface(Ui.BOLD);
        TextView said = text(mid, words ? r.optString("text") : "Add the words", Ui.BODY, words ? Ui.INK : Ui.OPEN_TEXT);
        said.setMinHeight(dp(48));
        said.setBackground(box(Ui.RAISED, words ? Ui.SUBTLEST : Ui.OPEN));
        said.setPadding(dp(10), dp(8), dp(10), dp(8));
        said.setContentDescription((words ? "Words: " + r.optString("text") : "Item " + n + " has no words yet") + ". Double tap to edit.");
        said.setOnClickListener(v -> editWalkWords(id, n, r.optString("text")));
        Ui.asButton(said);
        String line = walkLine(r, now);
        if (!line.isEmpty()) {
            boolean bad = hazard || !r.optString("error").isEmpty();
            TextView read = text(mid, line, Ui.SMALL, bad ? Ui.OPEN_TEXT : Ui.SUBTLE);
            int safe = line.indexOf("Make it safe first.");
            if (safe >= 0) {
                android.text.SpannableString shown = new android.text.SpannableString(line);
                shown.setSpan(new android.text.style.StyleSpan(Typeface.BOLD), safe, safe + "Make it safe first.".length(), 0);
                read.setText(shown);
            }
            if (bad) Ui.withMark(read, Ui.OPEN);
        }
        LinearLayout sev = new LinearLayout(this);
        LinearLayout.LayoutParams sl = new LinearLayout.LayoutParams(-1, -2);
        sl.topMargin = dp(8);
        row.addView(sev, sl);
        String chosen = r.optString("severity", Walk.STANDARD);
        String[][] levels = {{Walk.COSMETIC, "Cosmetic"}, {Walk.STANDARD, "Standard"}, {Walk.URGENT, "Urgent"}};
        for (String[] lv : levels) {
            boolean on = lv[0].equals(chosen), locked = hazard && !Walk.URGENT.equals(lv[0]);
            Button b = button(null, lv[1], false, 56);
            b.setTextSize(Ui.SMALL);
            b.setPadding(0, 0, 0, 0);
            b.setSingleLine(true);
            Ui.choice(b, on);
            b.setEnabled(!locked);
            if (locked) b.setAlpha(0.4f);
            b.setContentDescription("Item " + n + ", " + lv[1] + (on ? ", selected" : "") + (locked ? ". Stays urgent: the photo read saw a danger." : ""));
            b.setOnClickListener(v -> { try { walk.severity(id, lv[0]); } catch (Exception ignored) { } fillWalk(); });
            LinearLayout.LayoutParams bl = new LinearLayout.LayoutParams(0, dp(56), 1);
            if (lv != levels[0]) bl.leftMargin = dp(6);
            sev.addView(b, bl);
        }
        Button del = button(null, "Delete", false, 56);
        del.setTextSize(Ui.SMALL);
        del.setPadding(dp(10), 0, dp(4), 0);
        del.setContentDescription("Delete item " + n);
        del.setOnClickListener(v -> new AlertDialog.Builder(this).setMessage("Delete item " + n + "?")
                .setPositiveButton("Delete", (d, i) -> { try { walk.delete(id); } catch (Exception ignored) { } fillWalk(); kickWalk(); })
                .setNegativeButton("Cancel", null).show());
        LinearLayout.LayoutParams dl = new LinearLayout.LayoutParams(-2, dp(56));
        dl.leftMargin = dp(12);
        sev.addView(del, dl);
        return row;
    }

    /** The words of one row, typed (the keyboard's own microphone works here too). */
    private void editWalkWords(String id, int n, String current) {
        EditText typed = new EditText(this);
        typed.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        typed.setText(current);
        typed.setSelection(typed.getText().length());
        typed.setHint("For example: cracked tile by the sink");
        Ui.field(typed);
        new AlertDialog.Builder(this).setTitle("What's wrong in item " + n).setView(typed)
                .setPositiveButton("Save", (d, w) -> {
                    try { walk.edit(id, typed.getText().toString()); } catch (Exception ignored) { }
                    setStatus("");
                    fillWalk();
                    kickWalk(); // a row that waited for its words goes now
                })
                .setNegativeButton("Cancel", null).show();
    }

    /** Send N items: the walk ends at once and its rows finish in the background, with or without signal. */
    private void sendWalk() {
        org.json.JSONObject cur = walk.current();
        if (cur == null) { show(Screen.CAMERA); return; }
        int need = walk.needsWords();
        if (need > 0) { setStatus("Add the words to item " + need + ", or delete it."); return; }
        int n;
        try { n = walk.send(); } catch (Exception e) { setStatus("Not sent, so try again."); return; }
        status = n == 0 ? "Walk of " + cur.optString("unitLabel") + " ended." : "Sending " + items(n) + " for " + cur.optString("unitLabel") + ".";
        show(Screen.CAMERA);
        kickWalk();
    }

    // ---------- the photo read ----------
    /** A new capture's read: polled in the background from now, shown on the camera. */
    void startLook(String key) {
        lookKey = key;
        looks.remove(key);
        answeredRound = 0;
        lookStarted = SystemClock.uptimeMillis();
        pollLook(++lookGen);
    }

    /** One poll, then the next on the contract's schedule; stops on ready or error, or when a newer capture took over. */
    private void pollLook(int gen) {
        final String key = lookKey;
        if (key == null || sample) return;
        io.execute(() -> {
            org.json.JSONObject got = null;
            try { got = client().look(key); } catch (Exception ignored) { }
            final org.json.JSONObject g = got;
            runOnUiThread(() -> {
                if (gen != lookGen) return;
                boolean fresh = g != null && !Look.stale(g, answeredRound);
                if (fresh) looks.put(key, g);
                if (screen == Screen.REPORTS) fillReports();
                paintLook();
                long now = System.currentTimeMillis();
                long wait = Look.nextDelay(SystemClock.uptimeMillis() - lookStarted);
                if (!(fresh && Look.done(g, now)) && wait > 0) ui.postDelayed(() -> pollLook(gen), wait);
            });
        });
    }

    private TextView lookCard() {
        lookCard = text(null, "", Ui.BODY, Ui.ON_STAMP);
        lookCard.setPadding(dp(Ui.GUTTER), dp(12), dp(Ui.GUTTER), dp(12));
        lookCard.setBackground(box(Ui.STAMP, 0));
        lookCard.setMinHeight(dp(64));
        lookCard.setMaxLines(7);
        lookCard.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        Ui.asButton(lookCard);
        lookCard.setOnClickListener(v -> {
            org.json.JSONObject l = looks.get(lookKey);
            if (Look.canAnswer(l, System.currentTimeMillis(), answeredRound)) answerLookByVoice(l.optString("question"));
            else if (lookKey != null) openInBrowser(JiraClient.browseUrl(secrets.site(), lookKey));
        });
        paintLook();
        return lookCard;
    }

    /** The card's words: the label, then the read as it stands, then what a tap does. */
    private void paintLook() {
        if (lookCard == null || lookKey == null) return;
        org.json.JSONObject l = looks.get(lookKey);
        long now = System.currentTimeMillis();
        boolean ask = Look.canAnswer(l, now, answeredRound);
        String body = Look.LABEL + ". " + Look.card(lookKey, l, now) + (ask ? "\nTap to answer by voice." : "");
        // "Make it safe first." in bold, so a danger reads before the rest.
        android.text.SpannableString shown = new android.text.SpannableString(body);
        int safe = body.indexOf("Make it safe first.");
        if (safe >= 0) shown.setSpan(new android.text.style.StyleSpan(Typeface.BOLD), safe, safe + "Make it safe first.".length(), 0);
        lookCard.setText(shown);
        if (safe >= 0) Ui.withMark(lookCard, Ui.ON_STAMP_OPEN);
        lookCard.setContentDescription(body.replace("\n", ". ") + (ask ? "" : " Opens " + lookKey + " in the browser."));
    }

    /** The phone's own speech screen asks the question; the words go back as the answer comment. */
    private void answerLookByVoice(String question) {
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_PROMPT, question);
        try { startActivityForResult(i, LOOK_ANSWER); } catch (Exception e) { typeLookAnswer(); }
    }

    /** The typed answer, when speech heard nothing or is missing on this phone. */
    private void typeLookAnswer() {
        org.json.JSONObject l = looks.get(lookKey);
        if (!Look.canAnswer(l, System.currentTimeMillis(), answeredRound)) return;
        EditText typed = new EditText(this);
        typed.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        typed.setHint("Type your answer");
        Ui.field(typed);
        new AlertDialog.Builder(this).setTitle(l.optString("question")).setView(typed)
                .setPositiveButton("Send", (d, w) -> { String a = typed.getText().toString().trim(); if (!a.isEmpty()) sendLookAnswer(a); })
                .setNegativeButton("Cancel", null).show();
    }

    /** Posts once per question, then polls for the next round. */
    private void sendLookAnswer(String words) {
        final String key = lookKey;
        final org.json.JSONObject l = looks.get(key);
        if (key == null || !Look.canAnswer(l, System.currentTimeMillis(), answeredRound)) return;
        final int round = l.optInt("round", 1);
        answeredRound = round;
        io.execute(() -> {
            boolean sent;
            try { client().answerLook(key, words); sent = true; } catch (Exception e) { sent = false; }
            final boolean ok = sent;
            runOnUiThread(() -> {
                if (!ok) { answeredRound = round - 1; setStatus("Your answer did not send. Tap the card to try again."); paintLook(); return; }
                try {
                    // Until the server's next round shows up, the card says the answer is being read.
                    looks.put(key, new org.json.JSONObject(l.toString()).put("status", "pending").put("round", round + 1).put("at", java.time.Instant.now().toString()));
                } catch (org.json.JSONException ignored) { }
                lookStarted = SystemClock.uptimeMillis();
                paintLook();
                pollLook(++lookGen);
            });
        });
    }

    /** My reports: the read of the newest items, fetched once each in the background. */
    private void fetchLooks(java.util.List<Reports.Row> rows) {
        if (sample) return;
        final java.util.List<String> keys = new java.util.ArrayList<>();
        for (Reports.Row r : rows) if (!looks.containsKey(r.key) && keys.size() < 8) keys.add(r.key);
        if (keys.isEmpty()) return;
        io.execute(() -> {
            java.util.Map<String, org.json.JSONObject> got = new java.util.HashMap<>();
            try { JiraClient j = client(); for (String k : keys) { org.json.JSONObject l = j.look(k); if (l != null) got.put(k, l); } } catch (Exception ignored) { }
            runOnUiThread(() -> { looks.putAll(got); if (screen == Screen.REPORTS && !got.isEmpty()) fillReports(); });
        });
    }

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
        if (reportsEntry != null) reportsEntry.setVisibility(View.VISIBLE); // the list screen says why when it cannot load
        if (waitingEntry == null) return;
        boolean on = !waitingOff && (waitingRows != null || waitingError != null);
        waitingEntry.setVisibility(on ? View.VISIBLE : View.GONE);
        String n = waitingRows == null ? "" : Waiting.count(waitingRows.size());
        waitingEntry.setText(n.isEmpty() || "0".equals(n) ? "Waiting on me" : "Waiting on me, " + n);
        waitingEntry.setContentDescription(n.isEmpty() ? "Waiting on me. Opens the list." : "Waiting on me, " + n + ". Opens the list.");
    }

    private void showWaiting() {
        waitingBody = listScreen(this::refreshWaiting);
        fillWaiting();
    }

    /** Camera and Refresh at the top, then a scrolling column that refreshes on a pull at the top. */
    private LinearLayout listScreen(Runnable refresh) {
        frame.setBackgroundColor(Ui.BG);
        LinearLayout outer = column(dp(16));
        padForBars(outer);
        frame.addView(outer, new FrameLayout.LayoutParams(-1, -1));

        LinearLayout head = new LinearLayout(this);
        head.setGravity(Gravity.CENTER_VERTICAL);
        outer.addView(head, new LinearLayout.LayoutParams(-1, -2));
        Button back = button(null, "Camera", false, 56);
        back.setContentDescription("Camera, back to the camera");
        back.setPadding(0, 0, dp(Ui.GUTTER), 0);
        back.setOnClickListener(v -> show(Screen.CAMERA));
        head.addView(back, new LinearLayout.LayoutParams(-2, dp(56)));
        head.addView(new View(this), new LinearLayout.LayoutParams(0, 1, 1));
        Button again = button(null, "Refresh", false, 56);
        again.setContentDescription("Refresh the list");
        again.setPadding(dp(Ui.GUTTER), 0, 0, 0);
        again.setOnClickListener(v -> refresh.run());
        head.addView(again, new LinearLayout.LayoutParams(-2, dp(56)));

        ScrollView scroll = new ScrollView(this);
        LinearLayout body = column(0);
        scroll.addView(body);
        // Pull down at the top to refresh (the Refresh button does the same for TalkBack and gloves).
        final float[] downY = {-1};
        scroll.setOnTouchListener((v, e) -> {
            if (e.getAction() == MotionEvent.ACTION_DOWN) downY[0] = scroll.getScrollY() == 0 ? e.getY() : -1;
            else if (e.getAction() == MotionEvent.ACTION_UP && downY[0] >= 0 && scroll.getScrollY() == 0 && e.getY() - downY[0] > dp(96)) refresh.run();
            return false;
        });
        LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(-1, 0, 1);
        sp.topMargin = dp(8);
        outer.addView(scroll, sp);
        return body;
    }

    private void fillWaiting() {
        if (waitingBody == null) return;
        waitingBody.removeAllViews();
        LinearLayout title = new LinearLayout(this);
        title.setGravity(Gravity.CENTER_VERTICAL);
        boolean counted = waitingRows != null && waitingError == null && !waitingRows.isEmpty();
        String head = !counted ? "Waiting on me" : waitingRows.size() == 1 ? "1 punch item waits on you." : Waiting.count(waitingRows.size()) + " punch items wait on you.";
        title.addView(title(text(null, head, 24, Ui.INK)), new LinearLayout.LayoutParams(0, -2, 1));
        waitingBody.addView(title, new LinearLayout.LayoutParams(-1, -2));
        TextView live = text(waitingBody, "", Ui.BODY, Ui.INK);
        live.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        if (waitingError != null) {
            live.setText(waitingError);
            if (!waitingOff) Ui.withMark(live, Ui.OPEN);
            if (!waitingOff) button(waitingBody, "Try again", true, 64).setOnClickListener(v -> refreshWaiting());
            return;
        }
        if (waitingRows == null || waitingLoading && waitingRows.isEmpty()) { live.setText("Loading the items that wait on you."); return; }
        if (waitingRows.isEmpty()) {
            live.setText("Nothing waits on you.");
            if (myName != null) text(waitingBody, "Signed in as " + myName + ".", Ui.SMALL, Ui.SUBTLE);
            return;
        }
        live.setVisibility(View.GONE);
        long now = System.currentTimeMillis();
        for (Waiting.Row r : waitingRows) waitingBody.addView(waitingRow(r, now));
    }

    /** Photo first, then the decision word and key, the place, and how long it has waited. One tap opens it in the browser. */
    private View waitingRow(Waiting.Row r, long now) {
        LinearLayout row = listRow(r.thumbId);
        LinearLayout mid = column(0);
        LinearLayout.LayoutParams ml = new LinearLayout.LayoutParams(0, -2, 1);
        ml.leftMargin = r.thumbId == null ? 0 : dp(14);
        row.addView(mid, ml);
        TextView where0 = Ui.strong(text(mid, r.place, Ui.TITLE_S, Ui.INK));
        where0.setMaxLines(2);
        where0.setPadding(0, 0, 0, dp(2));
        LinearLayout line = new LinearLayout(this);
        line.setGravity(Gravity.CENTER_VERTICAL);
        mid.addView(line);
        Ui.marked(this, line, r.word, Ui.stateOf(r.word), Ui.SMALL).setPadding(0, 0, dp(10), 0);
        TextView where = Ui.mono(text(line, r.key, Ui.CAPTION, Ui.SUBTLE));
        where.setPadding(0, 0, 0, 0);
        where.setMaxLines(2);
        String age = Waiting.age(r.since, now);
        TextView ago = Ui.mono(text(row, age, Ui.CAPTION, Ui.SUBTLE));
        ago.setPadding(dp(10), 0, 0, 0);

        row.setContentDescription(r.word + " " + r.key + ", " + r.place + (age.isEmpty() ? "" : ", waiting " + Waiting.spoken(age)) + ". Opens in the browser.");
        row.setFocusable(true);
        row.setClickable(true);
        row.setOnClickListener(v -> openInBrowser(JiraClient.browseUrl(secrets.site(), r.key)));
        return row;
    }

    /** A list row with its photo: a 1 dp rule under it, and the ripple as press feedback (no shadow, no card). */
    private LinearLayout listRow(String thumbId) {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setMinimumHeight(dp(96));
        row.setPadding(0, dp(12), 0, dp(12));
        row.setBackground(new android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(Ui.SELECTED), ruleUnder(), null));
        if (thumbId != null) row.addView(thumbView(thumbId, 72), new LinearLayout.LayoutParams(dp(72), dp(72))); // no empty box for a row without a photo
        return row;
    }

    /** A hairline along the bottom, under each list row. */
    private LayerDrawable ruleUnder() { return Ui.ruleUnder(this); }

    /** A photo (or an empty frame in outline, no words), from the cache or loaded beside the main queue. */
    private View thumbView(String id, int size) {
        View thumb;
        Bitmap b = id == null ? null : thumbs.get(id);
        if (id == null) {
            View none = new View(this);
            GradientDrawable frame0 = new GradientDrawable();
            frame0.setColor(Ui.SUNKEN);
            frame0.setStroke(dp(1), Ui.BORDER);
            none.setBackground(frame0);
            thumb = none;
        } else {
            android.widget.ImageView img = new android.widget.ImageView(this);
            img.setScaleType(android.widget.ImageView.ScaleType.CENTER_CROP);
            img.setBackgroundColor(Ui.SUNKEN);
            if (b != null) img.setImageBitmap(b); else loadThumb(id, img, size);
            thumb = img;
        }
        thumb.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        return thumb;
    }

    // ---------- my reports ----------
    /** One JQL call as the signed-in person (or its fallback); the last list stays on screen when there is no signal. */
    private void refreshReports() {
        if (sample || reportsLoading || catalog == null || !catalog.fromJira || !secrets.has()) { fillReports(); return; }
        reportsLoading = true;
        fillReports();
        final Units.Catalog cat = catalog;
        io.execute(() -> {
            java.util.List<Reports.Row> rows = null;
            int refused = 0;
            try { rows = client().myReports(cat); }
            catch (JiraClient.HttpError e) { refused = e.code; }
            catch (Exception e) { refused = -1; }
            final java.util.List<Reports.Row> got = rows;
            final int code = refused;
            runOnUiThread(() -> {
                reportsLoading = false;
                if (sample) return;
                if (code == 401) { showSignIn("Sign in again: your site did not accept the saved API token."); return; }
                if (got != null) { reportRows = got; reportsError = null; fetchLooks(got); }
                else reportsError = code == -1 ? "Not updated: no connection." : "Not updated: Jira could not answer (" + code + ").";
                fillReports();
            });
        });
    }

    private void showReports() {
        reportsBody = listScreen(this::refreshReports);
        fillReports();
    }

    private void fillReports() {
        if (reportsBody == null) return;
        reportsBody.removeAllViews();
        java.util.Set<String> waiting = new java.util.HashSet<>();
        if (waitingRows != null) for (Waiting.Row w : waitingRows) waiting.add(w.key);
        int mine = 0;
        if (reportRows != null) for (Reports.Row r : reportRows) if (waiting.contains(r.key)) mine++;

        LinearLayout title = new LinearLayout(this);
        title.setGravity(Gravity.CENTER_VERTICAL);
        title.addView(title(text(null, "My reports", 24, Ui.INK)), new LinearLayout.LayoutParams(0, -2, 1));
        reportsBody.addView(title, new LinearLayout.LayoutParams(-1, -2));
        if (mine > 0) Ui.marked(this, reportsBody, mine + (mine == 1 ? " of them waits on you." : " of them wait on you."), Ui.FIXING_EDGE, Ui.BODY);
        TextView live = text(reportsBody, "", Ui.BODY, Ui.INK);
        live.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        if (catalog != null && !catalog.fromJira) { live.setText("My reports needs a SmartSnagFix project on your site."); return; }
        if (reportsError != null) {
            live.setText(reportsError);
            Ui.withMark(live, Ui.OPEN);
            if (reportRows == null) { button(reportsBody, "Try again", true, 64).setOnClickListener(v -> refreshReports()); return; }
        } else if (reportRows == null) { live.setText("Loading what you raised."); return; }
        else if (reportRows.isEmpty()) { live.setText("You have not raised anything yet."); return; }
        else live.setVisibility(View.GONE);

        long now = System.currentTimeMillis();
        for (java.util.Map.Entry<java.time.LocalDate, java.util.List<Reports.Row>> day : Reports.byDay(reportRows, java.time.ZoneId.systemDefault()).entrySet()) {
            TextView h = text(reportsBody, Reports.dayTitle(day.getKey(), day.getValue().size()), Ui.SMALL, Ui.SUBTLE);
            h.setAccessibilityHeading(true);
            h.setPadding(0, dp(20), 0, dp(4));
            for (Reports.Row r : day.getValue()) reportsBody.addView(reportRow(r, Reports.shown(r, waiting), now));
        }
    }

    /** Photo, place, one status word and the time since the last change; Re-check only on Proven and Ready to sign. */
    private View reportRow(Reports.Row r, String word, long now) {
        LinearLayout row = listRow(r.thumbId);
        LinearLayout mid = column(0);
        LinearLayout.LayoutParams ml = new LinearLayout.LayoutParams(0, -2, 1);
        ml.leftMargin = r.thumbId == null ? 0 : dp(14);
        row.addView(mid, ml);
        TextView where = text(mid, r.place, Ui.TITLE_S, Ui.INK);
        where.setTypeface(Ui.BOLD);
        where.setMaxLines(2);
        where.setPadding(0, 0, 0, dp(2));
        String age = Waiting.age(r.changed, now);
        LinearLayout line = new LinearLayout(this);
        line.setGravity(Gravity.CENTER_VERTICAL);
        mid.addView(line);
        TextView w = Ui.marked(this, line, word, Ui.stateOf(word), Ui.SMALL);
        w.setPadding(0, 0, 0, 0);
        // Under the word, so a row with Re-check beside it never breaks the age across lines.
        if (!age.isEmpty()) text(mid, "Changed " + Waiting.spoken(age) + " ago.", Ui.SMALL, Ui.SUBTLE).setPadding(0, dp(2), 0, 0);
        org.json.JSONObject look = looks.get(r.key);
        if (look != null) {
            TextView lk = text(mid, Look.LABEL + ". " + Look.card(r.key, look, now), Ui.SMALL, look.optBoolean("hazard") ? Ui.INK : Ui.SUBTLE);
            if (look.optBoolean("hazard")) Ui.withMark(lk, Ui.OPEN);
            lk.setMaxLines(1); // one line in the list; the whole read is on the camera card and read aloud
            lk.setEllipsize(android.text.TextUtils.TruncateAt.END);
            lk.setContentDescription(Look.LABEL + ". " + Look.card(r.key, look, now));
        }

        if (r.recheckable()) {
            Button again = button(null, "Re-check", false, 56);
            Ui.outline(again);
            again.setTextSize(Ui.SMALL);
            again.setPadding(dp(16), 0, dp(16), 0);
            again.setContentDescription("Re-check " + r.key + ", " + r.place);
            again.setOnClickListener(v -> startRecheck(r));
            LinearLayout.LayoutParams bl = new LinearLayout.LayoutParams(-2, dp(56));
            bl.leftMargin = dp(10);
            row.addView(again, bl);
        }
        row.setContentDescription(r.key + ", " + r.place + ", " + word + (age.isEmpty() ? "" : ", changed " + Waiting.spoken(age) + " ago") + ". Opens in the browser.");
        row.setFocusable(true);
        row.setClickable(true);
        row.setOnClickListener(v -> openInBrowser(JiraClient.browseUrl(secrets.site(), r.key)));
        return row;
    }

    /** The camera, set to the item's own unit and room, with its last proof photo in a corner. */
    private void startRecheck(Reports.Row r) {
        recheck = r;
        verdict = null;
        hazard = null;
        jpeg = null;
        bmp = null;
        px = py = -1;
        noteText = "";
        status = r.proofId == null ? "Photograph the same spot." : "Frame the same spot as the small photo.";
        show(Screen.CAMERA);
    }


    private void loadThumb(String id, android.widget.ImageView into, int size) {
        thumbIo.execute(() -> {
            try {
                byte[] data = client().thumbnail(id);
                BitmapFactory.Options o = new BitmapFactory.Options();
                o.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(data, 0, data.length, o);
                int step = 1;
                while (Math.min(o.outWidth, o.outHeight) / (step * 2) >= dp(size)) step *= 2;
                o = new BitmapFactory.Options();
                o.inSampleSize = step;
                Bitmap b = BitmapFactory.decodeByteArray(data, 0, data.length, o);
                if (b == null) return;
                runOnUiThread(() -> { thumbs.put(id, b); into.setImageBitmap(b); });
            } catch (Exception ignored) { } // the row still opens; the frame stays empty
        });
    }

    // ---------- public mode: anyone, no sign-in (docs/public-phone-contract.md) ----------
    /** A scrolling column on paper, clear of the system bars. */
    private LinearLayout page() {
        frame.setBackgroundColor(Ui.BG);
        ScrollView scroll = new ScrollView(this);
        LinearLayout col = column(dp(Ui.GUTTER));
        scroll.addView(col);
        padForBars(scroll);
        frame.addView(scroll, new FrameLayout.LayoutParams(-1, -1));
        return col;
    }

    /** A big button with one line under it saying who it is for. */
    private Button door(LinearLayout col, String label, String who, boolean primary) {
        Button b = button(col, label, primary, 64);
        b.setContentDescription(label + ". " + who);
        TextView t = text(col, who, Ui.SMALL, Ui.SUBTLE);
        t.setGravity(Gravity.CENTER_HORIZONTAL);
        t.setPadding(0, dp(4), 0, dp(Ui.GUTTER));
        t.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        return b;
    }

    private void showStart() {
        LinearLayout col = page();
        col.setGravity(Gravity.BOTTOM);
        col.setMinimumHeight(getResources().getDisplayMetrics().heightPixels - dp(120));
        title(text(col, Public.START_LEAD, 28, Ui.INK)).setPadding(0, 0, 0, dp(32));
        door(col, Public.GET_HELP, Public.GET_HELP_WHO, true).setOnClickListener(v -> {
            publicMode = true;
            status = "";
            show(Public.validZip(zip) ? Screen.CAMERA : Screen.P_ZIP);
        });
        door(col, Public.SIGN_IN, Public.SIGN_IN_WHO, false).setOnClickListener(v -> showSignIn(null));
    }

    private void showZip() {
        LinearLayout col = page();
        title(text(col, Public.ZIP_TITLE, 24, Ui.INK));
        text(col, Public.ZIP_LEAD, Ui.BODY, Ui.SUBTLE);
        EditText z = field(col, null, "5 digits", 0, zip);
        z.setInputType(InputType.TYPE_CLASS_NUMBER);
        z.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(5)});
        z.setAutofillHints(View.AUTOFILL_HINT_POSTAL_CODE);
        statusView = text(col, "", 16, Ui.OPEN_TEXT);
        statusView.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        setStatus("");
        button(col, Public.ZIP_SAVE, true, 72).setOnClickListener(v -> {
            String t = z.getText().toString().trim();
            if (!Public.validZip(t)) { setStatus(Public.ZIP_BAD); return; }
            zip = t;
            Public.saveZip(this, t);
            fixerList = null;
            show(read != null ? Screen.P_FIXERS : Screen.CAMERA);
        });
    }

    /** The photo with the mark where the finger pointed, the words heard, then Look at it. */
    private void showPublicWords() {
        PinImageView photo = new PinImageView(this);
        photo.setImageBitmap(bmp);
        photo.px = px;
        photo.py = py;
        photo.setContentDescription(px < 0 ? "Photo: tap where the problem is." : "Photo with the problem marked. Tap again to move the mark.");
        photo.setOnClickListener(v -> { px = photo.px; py = photo.py; if (px >= 0) setStatus(""); });
        LinearLayout col = withPhoto(photo);
        pickedLine(col);
        text(col, px < 0 ? "Tap the photo where the problem is." : "The mark is where you pointed. Drag it if it is off.", Ui.SMALL, Ui.SUBTLE);
        noteAndTalk(col, "What is wrong", Public.WORDS_HINT, "Say what is wrong");
        if (lookError != null) setStatus(lookError);
        text(col, Public.LOOK_NOTE, Ui.SMALL, Ui.SUBTLE).setPadding(0, dp(Ui.STEP), 0, 0);
        LinearLayout row = new LinearLayout(this);
        LinearLayout.LayoutParams rl = new LinearLayout.LayoutParams(-1, -2);
        rl.topMargin = dp(10);
        col.addView(row, rl);
        Button again = button(null, "Retake", false, 64);
        again.setContentDescription("Retake the photo");
        again.setOnClickListener(v -> { if (!looking) retake(); });
        row.addView(again, new LinearLayout.LayoutParams(0, dp(64), 1));
        Button go = button(null, looking ? Public.LOOKING : Public.LOOK, true, 64);
        go.setEnabled(!looking);
        go.setContentDescription("Look at it. Sends the photo, your words and your ZIP to SmartSnagFix. Nothing is kept.");
        go.setOnClickListener(v -> firstLook());
        LinearLayout.LayoutParams gl = new LinearLayout.LayoutParams(0, dp(64), 2);
        gl.leftMargin = dp(10);
        row.addView(go, gl);
    }

    private void firstLook() {
        if (looking) return;
        String words = note.getText().toString().trim();
        if (px < 0) { setStatus("Tap the photo where the problem is."); return; }
        if (words.length() < 3) { setStatus("Say or type what is wrong, in a few words."); return; }
        if (bmp == null) { retake(); return; }
        noteText = words;
        answers.clear();
        final Bitmap b = bmp;
        final double x = px, y = py;
        lookRound(() -> {
            byte[] photo = Public.forLook(b, x, y);
            try (java.io.FileOutputStream o = new java.io.FileOutputStream(PhotoProvider.file(this))) { o.write(photo); }
            return Public.lookPayload(photo, x, y, null, words, zip, 1, answers);
        });
    }

    private interface Payload { org.json.JSONObject make() throws Exception; }

    /** One round of the read on the background queue; the screen stays as it was if it fails, with the reason. */
    private void lookRound(Payload p) {
        looking = true;
        lookError = null;
        show(screen);
        io.execute(() -> {
            Public.Read r = null;
            String err = null;
            try { r = Public.look(p.make()); }
            catch (java.io.IOException e) { err = "No signal, so try again."; }
            catch (Exception e) { err = e.getMessage(); }
            final Public.Read got = r;
            final String why = err;
            runOnUiThread(() -> {
                looking = false;
                if (got != null) { if (answers.isEmpty()) firstSeen = got.seen; read = got; fixerList = null; show(Screen.P_READ); return; }
                if (screen == Screen.P_READ && !answers.isEmpty()) answers.remove(answers.size() - 1);
                lookError = why;
                show(screen);
            });
        });
    }

    /** The read: the safety line first when there is a hazard, what we see (a suggestion), the trade, one question. */
    private void showRead() {
        if (read == null) { show(Screen.P_WORDS); return; }
        LinearLayout col = page();
        if (!read.safety.isEmpty()) {
            TextView s = Ui.withMark(Ui.display(text(col, read.safety, Ui.DISPLAY, Ui.OPEN_TEXT)), Ui.OPEN);
            s.setTextColor(Ui.OPEN_TEXT);
            s.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        }
        boolean emergency = Public.emergency(read.hazard);
        if (emergency) { // the person taps to dial; nothing is called for them
            Button call = button(col, "Call 911", true, 72);
            call.setContentDescription("Call 911. Opens the dialer with 911 ready.");
            call.setOnClickListener(v -> startSafely(Public.dial("911"), "This phone cannot open the dialer."));
        }
        if (read.safety.isEmpty()) { // the screen's one sentence: who fixes it
            String who = Public.an(read.tradeLabel);
            title(text(col, Character.toUpperCase(who.charAt(0)) + who.substring(1) + " fixes this.", Ui.DISPLAY, Ui.INK));
        } else text(col, "Who fixes it: " + read.tradeLabel + ".", Ui.BODY, Ui.INK);
        if (bmp != null) {
            PinImageView photo = new PinImageView(this);
            photo.pinnable = false;
            photo.setImageBitmap(bmp);
            photo.px = px;
            photo.py = py;
            photo.setContentDescription("Your photo, with the problem marked");
            photo.setAdjustViewBounds(true); // full width at the photo's own shape
            LinearLayout.LayoutParams pl = new LinearLayout.LayoutParams(-1, -2);
            pl.topMargin = dp(Ui.STEP);
            col.addView(photo, pl);
        }
        // The disclaimer leads the sentence it qualifies, never as a label over it.
        TextView seen = text(col, Public.LABEL + ": " + read.seen, Ui.TITLE_S, Ui.INK);
        seen.setPadding(0, dp(Ui.GUTTER), 0, dp(4));
        seen.setAccessibilityHeading(true);


        boolean ask = !read.question.isEmpty() && answers.size() < Public.MAX_ROUNDS - 1;
        if (ask) {
            TextView q = text(col, read.question, Ui.TITLE_S, Ui.INK);
            q.setTypeface(Ui.BOLD);
            q.setPadding(0, dp(16), 0, dp(4));
            // One full-width button per answer: big targets, and long answers never wrap into a clipped box.
            for (String c : read.choices) {
                Button b = button(col, c, false, 56);
                Ui.outline(b);
                b.setEnabled(!looking);
                b.setContentDescription("Answer: " + c);
                b.setOnClickListener(v -> answer(c));
            }
            noteAndTalk(col, Public.ASK_SAY, "Type your answer", "Say your answer");
            note.setText("");
            Button send = button(col, looking ? Public.LOOKING : Public.ANSWER, false, 64);
            send.setEnabled(!looking);
            send.setOnClickListener(v -> { String a = note.getText().toString().trim(); if (a.length() < 2) setStatus("Say or type your answer."); else answer(a); });
        } else {
            statusView = text(col, "", 16, Ui.OPEN_TEXT);
            statusView.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        }
        setStatus(lookError == null ? "" : lookError);
        Button find = button(col, Public.FIND, !emergency, 72);
        find.setEnabled(!looking);
        find.setContentDescription("Find a fixer near " + zip);
        find.setOnClickListener(v -> show(Screen.P_WARRANTY));
    }

    private void answer(String a) {
        if (looking || read == null) return;
        answers.add(new String[]{read.question, a});
        final int round = answers.size() + 1;
        final String words = noteText;
        final java.util.List<String[]> sofar = new ArrayList<>(answers);
        final String seen = firstSeen != null ? firstSeen : read.seen;
        lookRound(() -> Public.lookPayload(null, -1, -1, seen, words, zip, round, sofar));
    }

    private void showWarranty() {
        LinearLayout col = page();
        title(text(col, Public.WARRANTY_TITLE, 24, Ui.INK));
        text(col, Public.WARRANTY_LEAD, Ui.BODY, Ui.SUBTLE).setPadding(0, dp(6), 0, dp(Ui.GUTTER));
        for (String[] a : new String[][]{{Public.YES, "b"}, {Public.NO, "f"}, {Public.NOT_SURE, "f"}}) {
            Button b = button(col, a[0], false, 64);
            Ui.outline(b);
            b.setOnClickListener(v -> show(a[1].equals("b") ? Screen.P_BUILDER : Screen.P_FIXERS));
        }
    }

    /** Under a builder warranty: the builder fixes it, so no fixer list; the person can send the photo on. */
    private void showBuilder() {
        LinearLayout col = page();
        title(text(col, Public.BUILDER_TITLE, 24, Ui.INK));
        text(col, Public.BUILDER_LEAD, Ui.BODY, Ui.INK).setPadding(0, dp(6), 0, dp(Ui.GUTTER));
        Button share = button(col, Public.BUILDER_SHARE, true, 72);
        share.setOnClickListener(v -> {
            Intent send = new Intent(Intent.ACTION_SEND).setType("image/jpeg")
                    .putExtra(Intent.EXTRA_SUBJECT, "A problem in my home under warranty")
                    .putExtra(Intent.EXTRA_TEXT, Public.mailBody("builder", noteText, read, answers, zip));
            if (PhotoProvider.file(this).length() > 0) send.putExtra(Intent.EXTRA_STREAM, PhotoProvider.uri()).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startSafely(Intent.createChooser(send, Public.BUILDER_SHARE), "No app on this phone can send it.");
        });
        button(col, "See fixers near " + zip + " anyway", false, 56).setOnClickListener(v -> show(Screen.P_FIXERS));
        statusView = text(col, "", 16, Ui.OPEN_TEXT);
    }

    private void loadFixers() {
        if (read == null || fixerList != null) return;
        fixersError = null;
        final String trade = read.trade, z = zip;
        io.execute(() -> {
            Public.Fixers f = null;
            String err = null;
            try { f = Public.fixers(trade, z); }
            catch (java.io.IOException e) { err = "No signal, so try again."; }
            catch (Exception e) { err = e.getMessage(); }
            final Public.Fixers got = f;
            final String why = err;
            runOnUiThread(() -> { fixerList = got; fixersError = why; if (screen == Screen.P_FIXERS) show(Screen.P_FIXERS); });
        });
    }

    /** Who can fix this near the ZIP: nearest first, no ranking words; the person calls or emails the one they choose. */
    private void showFixers() {
        LinearLayout col = page();
        LinearLayout head = new LinearLayout(this);
        head.setGravity(Gravity.CENTER_VERTICAL);
        head.setOrientation(LinearLayout.VERTICAL);
        head.setGravity(Gravity.START);
        head.addView(title(text(null, Public.fixersTitle(zip), 24, Ui.INK)), new LinearLayout.LayoutParams(-1, -2));
        Button change = button(null, Public.CHANGE_ZIP, false, 48);
        change.setPadding(0, 0, dp(Ui.GUTTER), 0);
        change.setContentDescription("Change ZIP code, now " + zip);
        change.setOnClickListener(v -> show(Screen.P_ZIP));
        head.addView(change, new LinearLayout.LayoutParams(-2, dp(48)));
        col.addView(head, new LinearLayout.LayoutParams(-1, -2));
        statusView = text(col, "", 16, Ui.OPEN_TEXT);
        statusView.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        setStatus("");
        if (fixerList == null) {
            if (fixersError != null) {
                setStatus(fixersError);
                button(col, "Try again", true, 64).setOnClickListener(v -> { fixersError = null; loadFixers(); show(Screen.P_FIXERS); });
            } else { text(col, "Loading the fixers near " + zip + ".", Ui.BODY, Ui.INK); loadFixers(); }
            return;
        }
        text(col, fixerList.note, Ui.SMALL, Ui.SUBTLE);
        String trade = fixerList.tradeLabel.isEmpty() ? read.tradeLabel : fixerList.tradeLabel;
        if (fixerList.rows.isEmpty()) text(col, Public.noneNear(zip), Ui.TITLE_S, Ui.INK);
        for (Public.Fixer f : fixerList.rows) fixerRow(col, f, trade);
        if (fixerList.rows.isEmpty() && fixerList.licenceUrl != null) button(col, Public.CHECK_BOARD, false, 64).setOnClickListener(v -> openInBrowser(fixerList.licenceUrl));
        if (fixerList.mapsUrl != null) {
            Button maps = button(col, Public.MAPS, false, 64);
            maps.setContentDescription("Search a map for " + Public.an(trade) + " near " + zip + ". Opens in the browser.");
            maps.setOnClickListener(v -> openInBrowser(fixerList.mapsUrl));
        }
    }

    private void fixerRow(LinearLayout col, Public.Fixer f, String trade) {
        LinearLayout row = column(0);
        row.setPadding(0, dp(14), 0, dp(14));
        row.setBackground(ruleUnder());
        col.addView(row, new LinearLayout.LayoutParams(-1, -2));
        TextView name = text(row, f.name, Ui.TITLE, Ui.INK);
        name.setTypeface(Ui.HEAVY);
        name.setAccessibilityHeading(true);
        text(row, f.line(trade), Ui.BODY, Ui.INK).setPadding(0, 0, 0, 0);
        Ui.mono(text(row, "License " + f.licenceState + " " + f.licence, Ui.CAPTION, Ui.SUBTLE)).setPadding(0, dp(2), 0, 0);
        String since = f.sinceLine();
        // Say "fictional" once: skip the row's line when the list's note already says it.
        if (f.fictional && fixerList.note != null && fixerList.note.toLowerCase(java.util.Locale.US).contains("skyline")) since = "";
        if (!since.isEmpty()) text(row, since, Ui.SMALL, Ui.SUBTLE).setPadding(0, dp(2), 0, 0);
        LinearLayout acts = new LinearLayout(this);
        LinearLayout.LayoutParams al = new LinearLayout.LayoutParams(-1, -2);
        al.topMargin = dp(8);
        row.addView(acts, al);
        if (f.phone != null) {
            Button call = button(null, Public.CALL, false, 56);
            Ui.outline(call);
            call.setContentDescription("Call " + f.name + ". Opens the dialer.");
            call.setOnClickListener(v -> startSafely(Public.dial(f.phone), "This phone cannot open the dialer."));
            acts.addView(call, new LinearLayout.LayoutParams(0, dp(56), 1));
        }
        if (f.email != null) {
            Button mail = button(null, Public.EMAIL, false, 56);
            Ui.outline(mail);
            mail.setContentDescription("Email " + f.name + ". Opens your mail app with what you saw.");
            mail.setOnClickListener(v -> emailFixer(f));
            LinearLayout.LayoutParams ml = new LinearLayout.LayoutParams(0, dp(56), 1);
            if (f.phone != null) ml.leftMargin = dp(10);
            acts.addView(mail, ml);
        }
        if (f.licenseUrl != null) {
            Button lic = button(row, Public.CHECK_LICENSE, false, 56);
            lic.setContentDescription("Check the license of " + f.name + " with the state. Opens in the browser.");
            lic.setOnClickListener(v -> openInBrowser(f.licenseUrl));
        }
    }

    /** The person's own mail app, with the read in the message; the photo only if they pick it. */
    private void emailFixer(Public.Fixer f) {
        String trade = fixerList != null && !fixerList.tradeLabel.isEmpty() ? fixerList.tradeLabel : read.tradeLabel;
        String subject = Public.subject(trade, zip), body = Public.mailBody(f.name, noteText, read, answers, zip);
        boolean hasPhoto = PhotoProvider.file(this).length() > 0;
        if (!hasPhoto) { startSafely(Public.mail(f.email, subject, body, null), "No mail app on this phone."); return; }
        new AlertDialog.Builder(this).setMessage(Public.ATTACH_ASK)
                .setPositiveButton(Public.ATTACH, (d, i) -> startSafely(Public.mail(f.email, subject, body, PhotoProvider.uri()), "No mail app on this phone."))
                .setNegativeButton(Public.NO_ATTACH, (d, i) -> startSafely(Public.mail(f.email, subject, body, null), "No mail app on this phone."))
                .show();
    }

    private void startSafely(Intent i, String otherwise) {
        try { startActivity(i); } catch (Exception e) { setStatus(otherwise); }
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

    // ---------- small view helpers (the tokens and controls live in Ui) ----------
    private int dp(int v) { return Ui.dp(this, v); }

    private void setStatus(String s) {
        status = s == null ? "" : s;
        if (statusView == null) return;
        // Brick is for a refusal or an error; progress words on paper stay quiet (the camera's stamp keeps its own color).
        if (screen != Screen.CAMERA) statusView.setTextColor(progress(status) ? Ui.SUBTLE : Ui.OPEN_TEXT);
        statusView.setText(status);
        statusView.setVisibility(status.isEmpty() ? View.GONE : View.VISIBLE);
    }

    static boolean progress(String s) { return s.startsWith("Sending") || s.startsWith("Listening") || s.startsWith("The microphone is on") || s.startsWith("Looking"); }

    /** Android 15 and later draw behind the system bars: keep content clear of them and of the keyboard. */
    private void padForBars(View v) { Ui.padForBars(v); }

    /** Dark icons on paper (light ones in dark mode), light icons over the camera. */
    private void lightBars(boolean paper) { Ui.bars(this, !paper); }

    private LinearLayout column(int pad) {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setPadding(pad, pad, pad, pad);
        return c;
    }

    private TextView text(ViewGroup parent, String s, int sp, int color) { return Ui.text(this, parent, s, sp, color); }

    /**
     * Upright: one column, the head, then the photo filling the middle, then the rest. On its side: the photo on the
     * left, the head and the rest on the right. Returns the column the rest goes into.
     */
    private LinearLayout withPhoto(View photo, View... head) {
        frame.setBackgroundColor(Ui.BG);
        photo.setBackgroundColor(Ui.BG); // no gray bands where the photo's shape leaves room
        boolean wide = getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        LinearLayout outer = column(dp(Ui.GUTTER));
        if (wide) outer.setOrientation(LinearLayout.HORIZONTAL);
        padForBars(outer);
        frame.addView(outer, new FrameLayout.LayoutParams(-1, -1));
        LinearLayout side = wide ? column(0) : outer;
        for (View h : head) side.addView(h, new LinearLayout.LayoutParams(-1, -2));
        if (wide) {
            outer.addView(photo, new LinearLayout.LayoutParams(0, -1, 1));
            LinearLayout.LayoutParams sl = new LinearLayout.LayoutParams(0, -1, 1);
            sl.leftMargin = dp(Ui.GUTTER);
            ScrollView scroll = new ScrollView(this);
            scroll.addView(side);
            outer.addView(scroll, sl);
        } else {
            LinearLayout.LayoutParams pl = new LinearLayout.LayoutParams(-1, 0, 1);
            pl.topMargin = dp(Ui.STEP);
            outer.addView(photo, pl);
        }
        return side;
    }

    private EditText field(ViewGroup parent, String name, String hint, int type, String value) {
        EditText e = new EditText(this);
        e.setId(View.generateViewId());
        if (name != null) label(parent, name, e);
        e.setHint(hint);
        Ui.field(e);
        e.setInputType(InputType.TYPE_CLASS_TEXT | type);
        e.setTypeface(Ui.SANS); // a password type switches the face to monospace
        e.setText(value);
        parent.addView(e);
        return e;
    }

    private GradientDrawable box(int fill, int stroke) { return Ui.box(this, fill, stroke); }

    /** The one sentence of a screen: display size, weight 800, a heading for TalkBack. */
    private TextView title(TextView t) { return Ui.display(t); }

    /** A visible label above an input, tied to it so TalkBack reads it (a hint alone disappears once typed in). */
    private TextView label(ViewGroup parent, String s, View input) { return Ui.label(this, parent, s, input); }

    /** The key the server returned, as a sentence; while there is none yet, "Sending" (never a placeholder key). */
    static String sentTitle(String key) {
        return key == null || !key.matches("[A-Z][A-Z0-9_]*-[1-9][0-9]*") ? "Sending" : key + " is sent.";
    }

    /** Solid ink while on (listening), else a plain control among equals. */
    private void flat(Button b, boolean filled) { Ui.choice(b, filled); }

    /** The one solid ink button, or a text button; added full width when a parent is given, else the caller places it. */
    private Button button(ViewGroup parent, String s, boolean primary, int heightDp) { return Ui.button(this, parent, s, primary, heightDp); }
}
