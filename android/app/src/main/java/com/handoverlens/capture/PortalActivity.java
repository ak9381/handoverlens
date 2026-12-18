package com.handoverlens.capture;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.text.InputType;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/**
 * The phone for people with no Jira seat (docs/contractor-phone-contract.md). Sign-in decides the mode:
 * crew: My jobs, the job's steps, one step per screen (photo, reading, "Say materials and labor"), sent; and
 * "Show who worked" on a labor day the bill withholds for workers not seen on site (crew photos, names, sign-in sheet).
 * home: My home (Is it fixed?, My requests), Report a problem (photo, mark, room, words, dangerous?), sent.
 * Everything goes out as a comment on the person's own portal request, through the outbox, so nothing is lost offline.
 */
public class PortalActivity extends Activity {
    static final String EXTRA_MODE = "mode", EXTRA_SAMPLE = "sample";
    private static final int CAMERA = 31, CAM_PERM = 32, MIC_PERM = 33, PICK = 34, VIDEO = 35, VID_PERM = 36;
    enum Screen { JOBS, JOB, STEP, CLAIM, SENT, EVIDENCE, HOME, PIN, WORDS, ASK, DONE, VIDEO }
    static final String[] ROOMS = Units.residentRooms(); // the unit list's names, so a report's room matches the site's

    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private SecretStore secrets;
    private Outbox outbox;
    private FrameLayout frame;
    private Screen screen;
    private boolean crewMode, sample, loading;
    private String error, myId;
    private TextView statusView;

    // crew
    private List<PortalClient.Req> jobs = new ArrayList<>();
    private final Map<String, PhoneBlock.Card> cards = new HashMap<>();
    private PortalClient.Req job;
    private int seq;
    private Integer crew;
    private Double hours, material, qty, reading;
    private String heard = "", door = "", materialFrom, sentText;
    /** The claim's Less and More rows show only after "Change the numbers"; at rest the numbers read as lines. */
    private boolean editNumbers;
    /** Which part of the claim shows (Flow.claimParts), and which part of Show who worked (Flow.EVIDENCE_PARTS). */
    private int claimPart, evidencePart;
    // crew evidence: the card's labor line asked about; each photo is {jpeg, bitmap, taken (null: no time)}
    private Map<String, String> labor;
    private final List<Object[]> crewShots = new ArrayList<>();
    private Object[] sheetShot;
    private boolean toSheet;
    private String workerNames = "", crewNote = "";
    // a critical step's video check: the step, the frames the phone kept (never the video) and what he said
    private int videoSeq;
    private List<byte[]> videoFrames;
    private String videoSaid = "";

    // home
    private List<PortalClient.Req> requests = new ArrayList<>();
    private final Map<String, String> words = new HashMap<>();
    private final java.util.Set<String> ready = new java.util.HashSet<>();
    private PortalClient.Req asking;
    private String room, said = "", doneText, doneWarn;
    private Boolean danger;
    /** A report asks one thing per screen: 0 the room, 1 the words, 2 whether it is dangerous. */
    private int part;
    private double px = -1, py = -1;
    private String[] reportType;

    // the photo being sent (both modes), and when the camera returned it
    private byte[] jpeg;
    private Bitmap bmp;
    private String takenAt;
    private Screen afterCamera;
    // A photo chosen from the gallery: takenAt is then its own EXIF time (null when it has none).
    private boolean fromGallery;

    private SpeechRecognizer rec;
    private boolean listening;
    private Button talk;
    private Runnable onHeard;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        Ui.load(this);
        secrets = new SecretStore(this);
        outbox = new Outbox(getFilesDir());
        crewMode = "crew".equals(getIntent().getStringExtra(EXTRA_MODE));
        sample = getIntent().getBooleanExtra(EXTRA_SAMPLE, false);
        frame = new FrameLayout(this);
        frame.setBackgroundColor(Ui.BG);
        setContentView(frame);
        show(crewMode ? Screen.JOBS : Screen.HOME);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (screen == Screen.JOBS || screen == Screen.HOME) refresh();
    }

    @Override
    protected void onPause() {
        super.onPause();
        stopListening();
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        if (rec != null) rec.destroy();
        io.shutdown();
    }

    // Phones below Android 13 only; 13 and later go through handleBack's OnBackInvokedCallback.
    @Override
    @SuppressWarnings("deprecation")
    @android.annotation.SuppressLint("GestureBackNavigation")
    public void onBackPressed() {
        if (screen == Screen.JOBS || screen == Screen.HOME) super.onBackPressed(); else goBack();
    }

    private Object backCallback;

    /**
     * Android 16 and later (this app targets 36) never call onBackPressed for back: one step back goes through this
     * callback, registered on every screen but the first, as in MainActivity. Without it, back closed the portal.
     */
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

    private void goBack() {
        if (screen == Screen.JOB || screen == Screen.SENT) show(Screen.JOBS);
        else if (screen == Screen.STEP) show(Screen.JOB);
        else if (screen == Screen.CLAIM && claimPart > 0) { claimPart--; show(Screen.CLAIM); }
        else if (screen == Screen.CLAIM) show(Screen.STEP);
        else if (screen == Screen.EVIDENCE && evidencePart > 0) { evidencePart--; show(Screen.EVIDENCE); }
        else if (screen == Screen.EVIDENCE) show(Screen.JOB);
        else if (screen == Screen.WORDS && asking == null && part > 0) { part--; show(Screen.WORDS); }
        else if (screen == Screen.WORDS && asking == null) show(Screen.PIN);
        else show(crewMode ? Screen.JOBS : Screen.HOME);
    }

    private PortalClient client() throws Exception { return new PortalClient(secrets.site(), secrets.email(), secrets.token()); }

    // ---------- loading ----------
    /** Sends what waits, then reads the person's requests: job cards for a crew, status words for a resident. */
    private void refresh() {
        if (sample || loading || !secrets.has()) return;
        loading = true;
        io.execute(() -> {
            String err = null;
            List<PortalClient.Req> got = new ArrayList<>();
            Map<String, PhoneBlock.Card> gotCards = new HashMap<>();
            Map<String, String> gotWords = new HashMap<>();
            java.util.Set<String> gotReady = new java.util.HashSet<>();
            try {
                PortalClient p = client();
                outbox.sendAll(p);
                if (myId == null) myId = p.myAccountId();
                for (PortalClient.Req r : p.myRequests(false)) {
                    PhoneBlock.Card c = PhoneBlock.readCard(r.description);
                    if (crewMode && c != null && c.open()) { got.add(r); gotCards.put(r.key, c); }
                    if (!crewMode && c == null && !r.summary.matches("(?i).*\\b(repair steps|after photo)\\b.*")) {
                        got.add(r);
                        List<String[]> cs = p.comments(r.key, myId);
                        String w = null;
                        for (String[] x : cs) { String st = PhoneBlock.statusOf(x[0]); if (st != null && !"true".equals(x[1])) w = st; }
                        gotWords.put(r.key, w != null ? w : Reports.wordFromCategory(r.statusCategory));
                        if (PhoneBlock.readyForOwner(cs)) gotReady.add(r.key);
                    }
                }
                if (!crewMode && reportType == null) reportType = p.reportType();
            } catch (JiraClient.HttpError e) {
                err = e.code == 401 ? "Sign in again: the site did not accept your API token." : "The portal said no (" + e.code + "). Try again later.";
            } catch (Exception e) {
                err = "No signal, so this list is from before.";
            }
            final String fe = err;
            runOnUiThread(() -> {
                loading = false;
                error = fe;
                if (fe == null) {
                    if (crewMode) { jobs = got; cards.clear(); cards.putAll(gotCards); }
                    else { requests = got; words.clear(); words.putAll(gotWords); ready.clear(); ready.addAll(gotReady); }
                }
                if (screen == Screen.JOBS || screen == Screen.HOME) show(screen);
            });
        });
    }

    // ---------- screens ----------
    private void show(Screen s) {
        stopListening();
        screen = s;
        handleBack(s != Screen.JOBS && s != Screen.HOME);
        frame.removeAllViews();
        statusView = null;
        talk = null;
        if (s == Screen.JOBS) showJobs();
        else if (s == Screen.JOB) showJob();
        else if (s == Screen.STEP) showStep();
        else if (s == Screen.CLAIM) showClaim();
        else if (s == Screen.SENT) showSent();
        else if (s == Screen.EVIDENCE) showEvidence();
        else if (s == Screen.HOME) showHome();
        else if (s == Screen.PIN) showPin();
        else if (s == Screen.WORDS) showWords();
        else if (s == Screen.ASK) showAsk();
        else if (s == Screen.DONE) showDone();
        else if (s == Screen.VIDEO) showVideo();
        frame.requestApplyInsets();
    }

    /** A scrolling page with a title (long press: sign out, behind a confirm) and a bottom area for the one action. */
    private LinearLayout page(String titleText, LinearLayout bottom) {
        LinearLayout outer = column(0);
        padForBars(outer);
        ScrollView scroll = new ScrollView(this);
        LinearLayout col = column(dp(Ui.GUTTER));
        scroll.addView(col);
        outer.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
        TextView t = Ui.display(text(col, titleText, Ui.DISPLAY, Ui.INK));
        t.setPadding(0, dp(Ui.STEP), 0, dp(Ui.STEP));
        if (screen == Screen.JOBS || screen == Screen.HOME) t.setOnLongClickListener(v -> { askSignOut(); return true; });
        if (bottom != null) {
            bottom.setPadding(dp(Ui.GUTTER), dp(4), dp(Ui.GUTTER), dp(Ui.GUTTER));
            bottom.setBackground(Ui.ruleOver(this));
            outer.addView(bottom, new LinearLayout.LayoutParams(-1, -2));
        }
        frame.addView(outer, new FrameLayout.LayoutParams(-1, -1));
        return col;
    }

    private void askSignOut() {
        new AlertDialog.Builder(this).setMessage("Sign out of " + secrets.site() + "? You'll need your API token to sign in again. Steps still on this phone stay here.")
                .setPositiveButton("Sign out", (d, i) -> { secrets.clear(); getSharedPreferences("handoverlens-mode", MODE_PRIVATE).edit().clear().apply(); startActivity(new Intent(this, MainActivity.class)); finish(); })
                .setNegativeButton("Cancel", null).show();
    }

    /** What waits in the outbox, said once at the top of a list. */
    private void outboxLine(LinearLayout col) {
        List<JSONObject> waiting = outbox.list();
        if (waiting.isEmpty()) return;
        String err = waiting.get(0).optString("error", "");
        TextView w = Ui.marked(this, col, waiting.size() + (waiting.size() == 1 ? " item is" : " items are") + " kept on this phone until there is signal." + (err.isEmpty() ? "" : " " + err), Ui.FIXING_EDGE, Ui.BODY);
        w.setTypeface(Ui.SANS);
    }

    // ----- crew: My jobs -----
    private void showJobs() {
        LinearLayout col = page("My jobs", null);
        outboxLine(col);
        if (error != null) Ui.withMark(text(col, error, Ui.BODY, Ui.INK), Ui.OPEN);
        if (jobs.isEmpty()) text(col, loading ? "Loading your jobs." : "No jobs for you right now. New jobs show here when the site team sends them.", Ui.BODY, Ui.SUBTLE);
        java.time.LocalDate today = java.time.LocalDate.now();
        for (PortalClient.Req r : jobs) {
            PhoneBlock.Card c = cards.get(r.key);
            if (c == null) continue;
            String due = PhoneBlock.dueWords(c.job.get("due"), today);
            LinearLayout row = row(r.key, c.place(), PhoneBlock.nextWords(c), due);
            row.setContentDescription(c.place() + ". " + PhoneBlock.nextWords(c) + ". " + due + ". Opens the job.");
            row.setOnClickListener(v -> { job = r; show(Screen.JOB); });
            col.addView(row);
        }
    }

    /** A list row: the last photo sent on the request (or a plain tile), the place in bold, then two short lines. */
    private LinearLayout row(String key, String place, String line1, String line2) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setMinimumHeight(dp(96));
        row.setPadding(0, dp(12), 0, dp(12));
        row.setBackground(new android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(Ui.SELECTED), rule(), null));
        ImageView img = new ImageView(this);
        img.setScaleType(ImageView.ScaleType.CENTER_CROP);
        img.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        Bitmap b = sampleThumbs.get(key);
        if (b == null) {
            java.io.File f = outbox.lastPhoto(key);
            if (f.exists()) b = decodeSmall(f);
        }
        img.setBackgroundColor(Ui.SUNKEN);
        if (b != null) img.setImageBitmap(b); else img.setBackground(box(Ui.SUNKEN, Ui.BORDER));
        row.addView(img, new LinearLayout.LayoutParams(dp(72), dp(72)));
        LinearLayout words = column(0);
        words.setPadding(dp(14), 0, 0, 0);
        TextView p = text(words, place, Ui.TITLE_S, Ui.INK);
        p.setTypeface(Ui.BOLD);
        int state = Ui.stateOf(line1);
        if (state != 0) Ui.marked(this, words, line1, state, Ui.SMALL); else text(words, line1, Ui.SMALL, Ui.INK);
        if (line2 != null && !line2.isEmpty()) {
            boolean late = line2.contains("overdue");
            TextView d = text(words, line2, Ui.SMALL, late ? Ui.INK : Ui.SUBTLE);
            if (late) { Ui.withMark(d, Ui.OPEN); }
        }
        row.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        row.setFocusable(true);
        return row;
    }
    /** Sample tiles from the debug harness (no network); empty in use. */
    final Map<String, Bitmap> sampleThumbs = new HashMap<>();

    private static Bitmap decodeSmall(java.io.File f) {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inSampleSize = 8;
        return BitmapFactory.decodeFile(f.getPath(), o);
    }

    // ----- crew: the job, its procedure as steps -----
    private void showJob() {
        PhoneBlock.Card c = cards.get(job.key);
        LinearLayout bottom = column(0);
        LinearLayout col = page(c.place(), bottom);
        String due = PhoneBlock.dueWords(c.job.get("due"), java.time.LocalDate.now());
        text(col, (due.isEmpty() ? c.item() + " has no due day" : c.item() + " is " + Character.toLowerCase(due.charAt(0)) + due.substring(1)) + ".", Ui.BODY, Ui.SUBTLE);
        int proven = 0;
        for (Map<String, String> s : c.steps) if ("done".equals(s.get("state"))) proven++;
        text(col, proven + " of " + c.total() + " steps are done.", Ui.TITLE_S, Ui.INK).setPadding(0, dp(Ui.GUTTER), 0, dp(Ui.STEP));
        strip(col, c);
        for (Map<String, String> l : c.labor) laborRow(col, l);
        Map<String, String> show = null;
        for (Map<String, String> l : c.labor) if (show == null && PhoneBlock.canShow(l.get("state"))) show = l;
        int ask = PhoneBlock.videoAsk(c);
        if (ask > 0) {
            Button go = button(bottom, "Record the video of step " + ask, true);
            go.setOnClickListener(v -> { videoSeq = ask; videoFrames = null; videoSaid = ""; show(Screen.VIDEO); });
        } else if (c.next() > 0) {
            Button go = button(bottom, "Record step " + c.next(), true);
            go.setOnClickListener(v -> startStep(c.next()));
        } else if (show != null) {
            final Map<String, String> l = show;
            button(bottom, "Show who worked", true).setOnClickListener(v -> startEvidence(l));
        } else text(bottom, PhoneBlock.nextWords(c), Ui.BODY, Ui.SUBTLE);
    }

    /**
     * The proof strip: every step in order, a frame each with its number in Mono (the step's photo stays with the
     * site team), the step being recorded framed in ink, then a square mark and one word, then the step's name.
     * Scrolls sideways inside itself; the page never does.
     */
    private void strip(LinearLayout col, PhoneBlock.Card c) {
        android.widget.HorizontalScrollView scroll = new android.widget.HorizontalScrollView(this);
        scroll.setHorizontalScrollBarEnabled(false);
        LinearLayout band = new LinearLayout(this);
        scroll.addView(band);
        int next = c.next();
        View current = null;
        // Two and a half cells across, so the cut at the edge reads as more to scroll.
        int cellW = (int) ((getResources().getDisplayMetrics().widthPixels - dp(2 * Ui.GUTTER)) / 2.5f) - dp(Ui.STEP);
        for (Map<String, String> s : c.steps) {
            int n = PhoneBlock.intOf(s.get("step"));
            String state = s.get("state"), word = PhoneBlock.stateWord(state);
            boolean now = n == next, done = "done".equals(state);
            LinearLayout cell = column(0);
            TextView frame0 = Ui.mono(text(cell, String.valueOf(n), Ui.NUM, done ? Ui.SUBTLE : Ui.INK));
            frame0.setGravity(Gravity.CENTER);
            if (!done) { // an outlined frame is a step still owed; a done step keeps only its number, mark and word
                GradientDrawable f = new GradientDrawable();
                f.setColor(now ? Ui.RAISED : 0);
                f.setStroke(dp(now ? 2 : 1), now ? Ui.BORDER_BOLD : Ui.SUBTLEST);
                frame0.setBackground(f);
            }
            frame0.getLayoutParams().height = dp(84);
            Ui.marked(this, cell, word, done ? Ui.VERIFIED : Ui.stateOf(word), Ui.SMALL).setPadding(0, dp(6), 0, 0);
            TextView name = text(cell, s.getOrDefault("name", ""), Ui.SMALL, Ui.SUBTLE);
            name.setMaxLines(3);
            name.setEllipsize(android.text.TextUtils.TruncateAt.END);
            cell.setContentDescription("Step " + n + ", " + s.getOrDefault("name", "") + ". " + word);
            cell.setFocusable(true);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(cellW, -2);
            lp.rightMargin = dp(Ui.STEP);
            band.addView(cell, lp);
            if (now) current = cell;
        }
        col.addView(scroll, new LinearLayout.LayoutParams(-1, -2));
        final View at = current;
        if (at != null) scroll.post(() -> scroll.scrollTo(Math.max(0, at.getLeft() - 2 * (cellW + dp(Ui.STEP))), 0));
    }

    /** A labor day with workers not seen on site: the ask, the money withheld, where it stands. Tappable while it may be sent. */
    private void laborRow(LinearLayout col, Map<String, String> l) {
        String state = l.get("state");
        boolean tap = PhoneBlock.canShow(state);
        LinearLayout r = column(0);
        r.setPadding(0, dp(4), 0, dp(Ui.STEP));
        r.setMinimumHeight(dp(64));
        boolean refused = "rejected".equals(state);
        r.setBackground(new android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(Ui.SELECTED), rule(), null));
        String ask = PhoneBlock.askText(PhoneBlock.intOf(l.get("notseen")), l.getOrDefault("day", ""));
        TextView a = Ui.withMark(text(r, ask, Ui.TITLE_S, Ui.INK), refused ? Ui.OPEN : Ui.FIXING_EDGE);
        a.setTypeface(Ui.BOLD);
        String held = PhoneBlock.withheldText(l.get("withheld"), l.get("currency"));
        if (held != null) text(r, money(held), Ui.TITLE_S, Ui.INK);
        String st = PhoneBlock.laborState(state, l.get("reason"));
        if (st != null) text(r, st, Ui.BODY, refused ? Ui.INK : Ui.SUBTLE);
        if (tap && cards.get(job.key) != null && cards.get(job.key).next() > 0) { // when the pinned button is not already Show who worked
            TextView go = Ui.strong(text(r, "Show who worked", Ui.BODY, Ui.INK));
            go.setPaintFlags(go.getPaintFlags() | android.graphics.Paint.UNDERLINE_TEXT_FLAG);
            go.setMinHeight(dp(48));
            go.setGravity(Gravity.CENTER_VERTICAL);
        }
        r.setContentDescription(ask + (held == null ? "" : " " + held) + (st == null ? "" : " " + st) + (tap ? " Opens Show who worked." : ""));
        r.setFocusable(true);
        if (tap) r.setOnClickListener(v -> startEvidence(l));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.topMargin = dp(16);
        col.addView(r, lp);
    }

    /** "$640 is withheld." with the amount in Mono and the words in the sans face. */
    private static CharSequence money(String held) {
        android.text.SpannableString m = new android.text.SpannableString(held);
        int end = held.indexOf(' ');
        m.setSpan(new android.text.style.TypefaceSpan(Ui.MONO_BOLD), 0, end > 0 ? end : held.length(), 0);
        return m;
    }

    private void startEvidence(Map<String, String> l) {
        labor = l;
        crewShots.clear();
        sheetShot = null;
        workerNames = "";
        crewNote = "";
        evidencePart = 0;
        show(Screen.EVIDENCE);
    }

    // ----- crew: show who worked, one thing per screen (crew photos, names, sign-in sheet, note and Send) -----
    private void showEvidence() {
        String day = labor.getOrDefault("day", "");
        LinearLayout bottom = column(0);
        evidencePart = Math.max(0, Math.min(evidencePart, Flow.EVIDENCE_PARTS - 1));
        LinearLayout col;
        if (evidencePart == 0) {
            col = page("Show who worked", bottom);
            text(col, PhoneBlock.askText(PhoneBlock.intOf(labor.get("notseen")), day), Ui.TITLE_S, Ui.INK);
            String held = PhoneBlock.withheldText(labor.get("withheld"), labor.get("currency"));
            if (held != null) text(col, money(held), Ui.TITLE_S, Ui.INK);
            if ("rejected".equals(labor.get("state"))) Ui.marked(this, col, PhoneBlock.laborState("rejected", labor.get("reason")), Ui.OPEN, Ui.BODY);
            label(col, "Photos of the crew at work that day");
            // The way to add a photo comes first, so the photos already taken never push it under the pinned bar.
            if (crewShots.size() < PhoneBlock.CREW_PHOTOS_MAX) {
                Button take = button(col, "Take a crew photo", false);
                Ui.outline(take);
                take.setContentDescription("Take a photo of the crew at work on " + PhoneBlock.shortDay(day));
                take.setOnClickListener(v -> { toSheet = false; camera(Screen.EVIDENCE); });
                Button pick = galleryButton(col, Screen.EVIDENCE, "Choose a photo of the crew at work from the gallery");
                pick.setOnClickListener(v -> { toSheet = false; gallery(Screen.EVIDENCE); });
            }
            for (int i = 0; i < crewShots.size(); i++) shotView(col, crewShots.get(i), "Crew photo " + (i + 1), PhoneBlock.markText((String) crewShots.get(i)[2], day, java.time.ZoneId.systemDefault()));
        } else if (evidencePart == 1) {
            col = page("Who worked that day?", bottom);
            EditText names = field(col, "Names, with commas between them", workerNames);
            names.setHint("For example: Ana Ruiz, Ben Cole");
            names.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_WORDS);
            onText(names, t -> workerNames = t);
        } else if (evidencePart == 2) {
            col = page("Add the sign-in sheet or gate log, if you have one.", bottom);
            if (sheetShot != null) shotView(col, sheetShot, "The sign-in sheet or gate log photo", null);
            Button sheet = button(col, sheetShot == null ? "Take a photo of the sheet" : "Retake the photo of the sheet", false);
            Ui.outline(sheet);
            sheet.setContentDescription("Take a photo of the sign-in sheet or gate log");
            sheet.setOnClickListener(v -> { toSheet = true; camera(Screen.EVIDENCE); });
            Button sheetPick = galleryButton(col, Screen.EVIDENCE, "Choose a photo of the sign-in sheet or gate log from the gallery");
            sheetPick.setOnClickListener(v -> { toSheet = true; gallery(Screen.EVIDENCE); });
        } else {
            col = page("Anything to add for the site team?", bottom);
            EditText note = field(col, "Note (optional)", crewNote);
            note.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(PhoneBlock.NOTE_MAX)});
            note.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
            note.setMaxLines(3);
            onText(note, t -> crewNote = t);
        }
        statusView = text(col, "", Ui.BODY, Ui.OPEN_TEXT);
        if (evidencePart < Flow.EVIDENCE_PARTS - 1) {
            Button next = button(bottom, evidencePart == 2 && sheetShot == null ? "Next, without a sheet" : "Next", true);
            next.setOnClickListener(v -> {
                String need = Flow.evidenceGate(evidencePart, crewShots.size(), workerNames);
                if (need != null) { setStatus(need); return; }
                evidencePart++;
                show(Screen.EVIDENCE);
            });
            return;
        }
        Button send = button(bottom, "Send the crew evidence", true);
        send.setContentDescription("Send the crew evidence for " + PhoneBlock.shortDay(day));
        send.setOnClickListener(v -> sendEvidence());
    }

    private void label(LinearLayout col, String s) {
        TextView l = Ui.label(this, col, s, null);
        l.setAccessibilityHeading(true);
    }

    /** A photo on the evidence screen, with its mark line in the refused color when the server will mark it. */
    private void shotView(LinearLayout col, Object[] shot, String spoken, String mark) {
        ImageView img = new ImageView(this);
        img.setImageBitmap((Bitmap) shot[1]);
        img.setScaleType(ImageView.ScaleType.FIT_CENTER);
        View f = Ui.stamped(this, img, stamp(null, (String) shot[2]));
        f.setContentDescription(spoken + (mark == null ? "" : ". " + mark));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.topMargin = dp(8);
        col.addView(f, lp);
        if (mark != null) {
            TextView m = Ui.marked(this, col, mark, Ui.OPEN, Ui.SMALL);
            m.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        }
    }

    private void onText(EditText e, java.util.function.Consumer<String> to) {
        e.addTextChangedListener(new android.text.TextWatcher() {
            public void beforeTextChanged(CharSequence s, int a, int b, int c) { }
            public void onTextChanged(CharSequence s, int a, int b, int c) { to.accept(s.toString()); }
            public void afterTextChanged(android.text.Editable x) { }
        });
    }

    /** One comment with every photo, through the outbox: the photos and the words stay on the phone until the portal has them. */
    private void sendEvidence() {
        String need = Flow.evidenceGate(Flow.EVIDENCE_PARTS - 1, crewShots.size(), workerNames);
        if (need != null) { setStatus(need); return; }
        List<String> names = PhoneBlock.names(workerNames);
        String id = PhoneBlock.newId();
        String day = labor.getOrDefault("day", "");
        String[] taken = new String[crewShots.size()];
        Map<String, byte[]> files = new java.util.LinkedHashMap<>();
        for (int i = 0; i < taken.length; i++) {
            taken[i] = (String) crewShots.get(i)[2];
            files.put(PhoneBlock.crewPhotoName(id, i + 1), (byte[]) crewShots.get(i)[0]);
        }
        if (sheetShot != null) files.put(PhoneBlock.sheetName(id), (byte[]) sheetShot[0]);
        String body = PhoneBlock.crew(id, day, taken, sheetShot != null, sheetShot == null ? null : (String) sheetShot[2], names, crewNote);
        final PhoneBlock.Card c = cards.get(job.key);
        final PortalClient.Req j = job;
        bmp = (Bitmap) crewShots.get(0)[1];
        px = py = -1;
        asking = null;
        setStatus("Sending");
        io.execute(() -> {
            boolean queued = true;
            try {
                outbox.addFiles(Outbox.item(id, "crew", j.key, j.serviceDeskId, body, "Crew evidence for " + PhoneBlock.shortDay(day) + ", " + (c == null ? j.key : c.place())), files);
                if (!sample) outbox.sendAll(client());
                queued = outbox.list().stream().anyMatch(x -> id.equals(x.optString("id")));
            } catch (Exception ignored) { }
            final boolean q = queued;
            runOnUiThread(() -> {
                doneText = q ? "Kept on this phone. It sends when there is signal." : "Your evidence is with the site engineer for review.";
                doneWarn = null;
                show(Screen.DONE);
            });
        });
    }

    private void startStep(int n) {
        seq = n;
        jpeg = null; bmp = null; takenAt = null; fromGallery = false;
        crew = null; hours = null; material = null; qty = null; reading = null; materialFrom = null; heard = ""; editNumbers = false; claimPart = 0;
        show(Screen.STEP);
    }

    private Map<String, String> step() { PhoneBlock.Card c = cards.get(job.key); return c == null ? null : c.step(seq); }

    // ----- crew: one step, what the photo must show -----
    private void showStep() {
        Map<String, String> s = step();
        PhoneBlock.Card c = cards.get(job.key);
        LinearLayout bottom = column(0);
        LinearLayout col = page("Step " + seq + " of " + c.total(), bottom);
        TextView name = text(col, s == null ? "" : s.getOrDefault("name", ""), Ui.TITLE, Ui.INK);
        name.setTypeface(Ui.BOLD);
        boolean numbers = s != null && "numbers".equals(s.get("state"));
        text(col, numbers ? "The engineer sent back the numbers only. The first photo stays." : "The photo must show " + mustShow(s == null ? "" : s.getOrDefault("photo", "")) + ".", Ui.TITLE_S, Ui.INK).setPadding(0, dp(Ui.STEP), 0, dp(4));
        if (s != null && "yes".equals(s.get("witness"))) text(col, "After the photo, record a 30 second video of this step.", Ui.BODY, Ui.SUBTLE);
        if (s != null && "redo".equals(s.get("state"))) Ui.marked(this, col, "This step was sent back. Take it again.", Ui.OPEN, Ui.BODY).setTextColor(Ui.OPEN_TEXT);
        statusView = text(col, "", Ui.BODY, Ui.OPEN_TEXT);
        Button take = button(bottom, numbers ? "Enter the numbers again" : "Take the photo of step " + seq, true);
        take.setContentDescription(numbers ? "Next, enter the numbers again" : "Take photo of step " + seq);
        take.setOnClickListener(v -> { if (numbers) show(Screen.CLAIM); else camera(Screen.CLAIM); });
        if (!numbers) galleryButton(bottom, Screen.CLAIM, "Choose a photo of step " + seq + " from the gallery");
    }

    /** "Photo of both coats with the upturn visible" reads as "both coats with the upturn visible" after "must show". */
    static String mustShow(String evidence) { return evidence.replaceFirst("(?i)^(a )?(clear )?photo (of|showing) ", ""); }

    // ----- crew: the photo, the reading, materials and labor, send -----
    private void showClaim() {
        Map<String, String> s = step();
        if (s == null) { show(Screen.JOB); return; }
        Spoken.Step sp = PhoneBlock.spokenStep(s);
        PhoneBlock.Card c = cards.get(job.key);
        String[] lim = PhoneBlock.reading(s.get("reading"));
        boolean test = "test".equals(s.get("kind")) && lim != null;
        boolean asks = sp.crewMax != null || sp.matName != null || sp.qtyName != null;
        // One thing per screen: the photo, then the numbers, then the door code; the last part records the step.
        List<String> parts = Flow.claimParts(bmp != null, asks || test, c != null && c.door());
        claimPart = Math.max(0, Math.min(claimPart, parts.size() - 1));
        String part = parts.get(claimPart);
        boolean last = claimPart == parts.size() - 1;
        LinearLayout bottom = column(0);
        String total = c == null ? "" : " of " + c.total();
        EditText doorField = null;
        if (Flow.PHOTO.equals(part)) {
            LinearLayout col = page("Step " + seq + total, bottom);
            ImageView img = new ImageView(this);
            img.setImageBitmap(bmp);
            img.setScaleType(ImageView.ScaleType.FIT_CENTER);
            View f = Ui.stamped(this, img, stamp("Step " + seq, takenAt));
            f.setContentDescription("The photo of step " + seq);
            col.addView(f, new LinearLayout.LayoutParams(-1, -2));
            Ui.strong(text(col, s.getOrDefault("name", ""), Ui.TITLE_S, Ui.INK)).setPadding(0, dp(Ui.STEP), 0, 0);
            pickedLine(col);
            LinearLayout redo = new LinearLayout(this);
            col.addView(redo, new LinearLayout.LayoutParams(-1, -2));
            Button again = button(null, "Retake photo", false);
            again.setOnClickListener(v -> camera(Screen.CLAIM));
            redo.addView(again, new LinearLayout.LayoutParams(0, dp(Ui.ACTION), 1));
            Button other = galleryButton(null, Screen.CLAIM, "Pick another photo of step " + seq + " from the gallery");
            other.setText("Pick another");
            redo.addView(other, new LinearLayout.LayoutParams(0, dp(Ui.ACTION), 1));
            statusView = text(col, "", Ui.BODY, Ui.OPEN_TEXT);
        } else if (Flow.NUMBERS.equals(part)) {
            LinearLayout col = page(asks || test ? "What went into step " + seq + "?" : "Step " + seq + total, bottom);
            if (test) {
                if (reading == null) reading = 0.0;
                stepper(col, "Reading in " + lim[0], () -> reading, v -> reading = v, 0.1, "Limit: " + lim[1] + " " + lim[2] + " " + lim[0] + ".");
            }
            if (asks) numbers(col, sp);
            statusView = text(col, "", Ui.BODY, Ui.OPEN_TEXT);
        } else {
            LinearLayout col = page("Enter the code on this unit's door", bottom);
            doorField = field(col, null, door);
            doorField.setHint("The digits on the door's keypad");
            doorField.setInputType(InputType.TYPE_CLASS_NUMBER);
            statusView = text(col, "", Ui.BODY, Ui.OPEN_TEXT);
        }
        if (!last) {
            Button next = button(bottom, "Next", true);
            next.setContentDescription("Next, " + (Flow.NUMBERS.equals(parts.get(claimPart + 1)) ? "the crew, hours and materials" : "the door code"));
            next.setOnClickListener(v -> {
                String need = Flow.NUMBERS.equals(part) ? Flow.claimNumbersGate(sp, "work".equals(s.get("kind")), crew, material, qty) : null;
                if (need != null) { setStatus(need); return; }
                claimPart++;
                show(Screen.CLAIM);
            });
            return;
        }
        final EditText df = doorField;
        Button send = button(bottom, "Record step " + seq, true);
        send.setContentDescription("Record step " + seq + " and send it");
        send.setOnClickListener(v -> sendStep(s, sp, df == null ? null : df.getText().toString().trim()));
    }

    /** The crew, hours and materials: said aloud, read back as lines, Less and More only after "Change the numbers". */
    private void numbers(LinearLayout col, Spoken.Step sp) {
        talk = button(col, "Say materials and labor", false);
        Ui.outline(talk);
        talk.setContentDescription("Hold to talk. Say the crew, the hours and the materials used. Double tap to start or stop.");
        holdToTalk(talk, said1 -> {
            heard = said1;
            Spoken.Result r = Spoken.parse(said1, sp);
            if (r.crew != null) crew = r.crew;
            if (r.hours != null) hours = r.hours;
            if (r.materialQty != null) { material = r.materialQty; materialFrom = r.materialFrom; }
            if (r.qty != null) qty = r.qty;
            show(Screen.CLAIM);
            if (!r.others.isEmpty()) setStatus("Not on this step's list, so not counted: " + others(r.others) + ".");
        });
        if (!heard.isEmpty()) text(col, "Heard: " + heard, Ui.SMALL, Ui.SUBTLE);
        String crewLine = crew == null ? "The allowance is " + sp.crewMax + "." : PhoneBlock.lineWords("Crew", crew, "", (double) (sp.crewMax == null ? 0 : sp.crewMax));
        String hoursLine = hours == null ? "Hours on this step, for the record." : PhoneBlock.lineWords("Hours", hours, "h", null);
        String matLine = sp.matName == null ? null : material == null ? "The allowance is " + Spoken.fmt(sp.matMax == null ? 0 : sp.matMax) + " " + sp.matUnit + "." : PhoneBlock.lineWords(sp.matName, material, sp.matUnit, sp.matMax) + (materialFrom == null ? "" : " Said as " + materialFrom + ".");
        String qtyLine = sp.qtyName == null ? null : qty == null ? "The " + sp.qtyName.toLowerCase(java.util.Locale.US) + " this step covers." : PhoneBlock.lineWords(sp.qtyName, qty, sp.qtyUnit, null);
        if (editNumbers) {
            if (sp.crewMax != null) stepper(col, "Crew", () -> crew == null ? null : (double) crew, v -> crew = (int) Math.max(1, Math.round(v)), 1, crewLine);
            stepper(col, "Hours", () -> hours, v -> hours = v <= 0 ? null : v, 0.5, hoursLine);
            if (sp.matName != null) {
                double inc = sp.matMax != null && sp.matMax <= 5 ? 0.25 : 1;
                stepper(col, sp.matName + " in " + sp.matUnit, () -> material, v -> { material = v < 0 ? 0 : v; materialFrom = null; }, inc, matLine);
            }
            if (sp.qtyName != null) stepper(col, sp.qtyName + " in " + sp.qtyUnit, () -> qty, v -> qty = v < 0 ? 0 : v, 1, qtyLine);
            return;
        }
        // At rest only what was heard, as lines; an over-allowance line keeps its mark.
        for (String line : new String[]{sp.crewMax != null && crew != null ? crewLine : null, hours != null ? hoursLine : null, material != null ? matLine : null, qty != null ? qtyLine : null}) {
            if (line == null) continue;
            TextView w = text(col, line, Ui.BODY, Ui.INK);
            if (line.contains("over the allowance")) Ui.withMark(w, Ui.OPEN);
        }
        Button change = button(col, heard.isEmpty() ? "Enter the numbers" : "Change the numbers", false);
        change.setContentDescription((heard.isEmpty() ? "Enter" : "Change") + " the crew, hours and materials with Less and More");
        change.setOnClickListener(v -> { editNumbers = true; show(Screen.CLAIM); });
    }

    private static String others(List<String[]> o) {
        StringBuilder b = new StringBuilder();
        for (String[] x : o) b.append(b.length() == 0 ? "" : ", ").append(x[0]).append(' ').append(x[1]);
        return b.toString();
    }

    interface Get { Double get(); }
    interface Setter { void set(double v); }

    /** A number with Less and More (64 dp each) and its line in words under it. */
    private void stepper(LinearLayout col, String label, Get get, Setter set, double inc, String line) {
        Ui.label(this, col, label, null);
        LinearLayout r = new LinearLayout(this);
        r.setGravity(Gravity.CENTER_VERTICAL);
        Button less = button(null, "Less", false);
        Button more = button(null, "More", false);
        Ui.outline(less);
        Ui.outline(more);
        TextView v = text(null, get.get() == null ? "Not set" : Spoken.fmt(get.get()), get.get() == null ? Ui.BODY : Ui.NUM, get.get() == null ? Ui.SUBTLE : Ui.INK);
        v.setGravity(Gravity.CENTER);
        v.setTypeface(get.get() == null ? Ui.SANS : Ui.MONO);
        v.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        less.setContentDescription("Less " + label);
        more.setContentDescription("More " + label);
        less.setOnClickListener(x -> { Double c = get.get(); set.set(Spoken.round2((c == null ? 0 : c) - inc)); show(screen); });
        more.setOnClickListener(x -> { Double c = get.get(); set.set(Spoken.round2((c == null ? 0 : c) + inc)); show(screen); });
        r.addView(less, new LinearLayout.LayoutParams(0, dp(64), 1));
        r.addView(v, new LinearLayout.LayoutParams(0, -2, 1));
        r.addView(more, new LinearLayout.LayoutParams(0, dp(64), 1));
        col.addView(r, new LinearLayout.LayoutParams(-1, -2));
        boolean over = line.contains("over the allowance");
        TextView w = text(col, line, Ui.SMALL, over ? Ui.INK : Ui.SUBTLE);
        if (over) { Ui.withMark(w, Ui.OPEN); }
        w.setContentDescription(label + ". " + line);
    }

    private void sendStep(Map<String, String> s, Spoken.Step sp, String doorCode) {
        boolean numbers = "numbers".equals(s.get("state"));
        if (!numbers && jpeg == null) { setStatus("Take the photo of this step first."); return; }
        String need = Flow.claimNumbersGate(sp, "work".equals(s.get("kind")), crew, material, qty);
        if (need == null) need = Flow.doorGate(doorCode);
        if (need != null) { setStatus(need); return; }
        door = doorCode == null ? "" : doorCode;
        String id = PhoneBlock.newId();
        String plain = PhoneBlock.step(id, seq, !numbers, numbers ? null : takenAt, crew, hours, material, sp.matUnit, qty, "test".equals(s.get("kind")) ? reading : null, doorCode, heard);
        String body = !numbers && fromGallery ? PhoneBlock.picked(plain, Picked.words(takenAt, java.time.ZoneId.systemDefault()), stepMarked(s)) : plain;
        final PhoneBlock.Card c = cards.get(job.key);
        final PortalClient.Req j = job;
        final byte[] photo = numbers ? null : jpeg;
        setStatus("Sending");
        io.execute(() -> {
            boolean queued = true;
            try {
                outbox.add(Outbox.item(id, "step", j.key, j.serviceDeskId, body, "Step " + seq + ", " + (c == null ? j.key : c.place())), photo);
                if (!sample) outbox.sendAll(client());
                queued = outbox.list().stream().anyMatch(x -> id.equals(x.optString("id")));
            } catch (Exception ignored) { }
            final boolean q = queued;
            runOnUiThread(() -> { sentText = PhoneBlock.sentWords(seq, s, q); show(Screen.SENT); });
        });
    }

    // ----- crew: a critical step's video, with what he did said aloud (typed when speech is not there) -----
    private void showVideo() {
        LinearLayout bottom = column(0);
        LinearLayout col = page("Video of step " + videoSeq, bottom);
        text(col, "Step " + videoSeq + " is hard to check once covered. Record a 30 second video and say what you did.", Ui.TITLE_S, Ui.INK).setPadding(0, 0, 0, dp(Ui.STEP));
        if (videoFrames != null && !videoFrames.isEmpty()) {
            LinearLayout row = new LinearLayout(this);
            int w = (getResources().getDisplayMetrics().widthPixels - dp(2 * Ui.GUTTER)) / PhoneBlock.FRAMES - dp(4);
            for (byte[] f : videoFrames) {
                ImageView img = new ImageView(this);
                img.setImageBitmap(BitmapFactory.decodeByteArray(f, 0, f.length));
                img.setScaleType(ImageView.ScaleType.CENTER_CROP);
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(w, w * 3 / 4);
                lp.setMargins(0, 0, dp(4), 0);
                row.addView(img, lp);
            }
            row.setContentDescription(videoFrames.size() + " frames kept from the video");
            col.addView(row, new LinearLayout.LayoutParams(-1, -2));
        }
        EditText note = field(col, "What you did", videoSaid);
        note.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        note.setMaxLines(4);
        note.addTextChangedListener(new android.text.TextWatcher() {
            public void beforeTextChanged(CharSequence s, int a, int b, int c) { }
            public void onTextChanged(CharSequence s, int a, int b, int c) { videoSaid = s.toString(); }
            public void afterTextChanged(android.text.Editable e) { }
        });
        talk = button(col, "Hold to talk", false);
        Ui.outline(talk);
        talk.setContentDescription("Hold to talk. Say what you did on this step. Double tap to start or stop.");
        holdToTalk(talk, w -> { videoSaid = (note.getText().toString().trim() + " " + w).trim(); show(Screen.VIDEO); });
        statusView = text(col, "", Ui.BODY, Ui.OPEN_TEXT);
        boolean have = videoFrames != null && !videoFrames.isEmpty();
        if (have) {
            button(bottom, "Send video", true).setOnClickListener(v -> sendVideo());
            Button again = button(bottom, "Record again", false);
            again.setOnClickListener(v -> recordVideo());
        } else button(bottom, "Record video", true).setOnClickListener(v -> recordVideo());
    }

    /** The phone's own camera app, video, 30 s at most. The file stays on the phone; only its frames are kept here. */
    private void recordVideo() {
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) { requestPermissions(new String[]{Manifest.permission.CAMERA}, VID_PERM); return; }
        Intent i = new Intent(MediaStore.ACTION_VIDEO_CAPTURE).putExtra(MediaStore.EXTRA_DURATION_LIMIT, PhoneBlock.VIDEO_MAX_S).putExtra(MediaStore.EXTRA_VIDEO_QUALITY, 0);
        try { startActivityForResult(i, VIDEO); } catch (Exception e) { setStatus("No camera app on this phone records video."); }
    }

    private void sendVideo() {
        String need = Flow.videoGate(videoFrames == null ? 0 : videoFrames.size(), videoSaid);
        if (need != null) { setStatus(need); return; }
        String id = PhoneBlock.newId();
        String body = PhoneBlock.video(id, videoSeq, videoFrames.size(), videoSaid.trim());
        Map<String, byte[]> files = new java.util.LinkedHashMap<>();
        for (int i = 0; i < videoFrames.size(); i++) files.put(PhoneBlock.frameName(id, i + 1), videoFrames.get(i));
        final PhoneBlock.Card c = cards.get(job.key);
        final PortalClient.Req j = job;
        final int n = videoSeq;
        setStatus("Sending");
        io.execute(() -> {
            boolean queued = true;
            try {
                outbox.addFiles(Outbox.item(id, "video", j.key, j.serviceDeskId, body, "Video of step " + n + ", " + (c == null ? j.key : c.place())), files);
                if (!sample) outbox.sendAll(client());
                queued = outbox.list().stream().anyMatch(x -> id.equals(x.optString("id")));
            } catch (Exception ignored) { }
            final boolean q = queued;
            runOnUiThread(() -> {
                sentText = q ? "The video of step " + n + " is kept on this phone. It sends when there is signal." : "Video of step " + n + " sent. Wait for the site engineer to check step " + n + ".";
                bmp = null;
                videoFrames = null;
                show(Screen.SENT);
            });
        });
    }

    // ----- crew: sent -----
    private void showSent() {
        LinearLayout bottom = column(0);
        LinearLayout col = page(sentText == null ? "Sent" : sentText, bottom);
        if (bmp != null) {
            ImageView img = new ImageView(this);
            img.setImageBitmap(bmp);
            img.setScaleType(ImageView.ScaleType.FIT_CENTER);
            View f = Ui.stamped(this, img, stamp("Step " + seq, takenAt));
            f.setContentDescription("The photo of step " + seq);
            col.addView(f, new LinearLayout.LayoutParams(-1, -2));
        }
        text(col, "The site team answers on the job in the portal. A refusal says why.", Ui.BODY, Ui.SUBTLE);
        PhoneBlock.Card c = job == null ? null : cards.get(job.key);
        int next = c == null ? 0 : nextAfter(c, seq);
        if (next > 0) {
            Button go = button(bottom, "Next step", true);
            go.setContentDescription("Next step, step " + next);
            go.setOnClickListener(v -> startStep(next));
            Button back = button(bottom, "My jobs", false);
            back.setOnClickListener(v -> { show(Screen.JOBS); refresh(); });
        } else {
            Button back = button(bottom, "My jobs", true);
            back.setOnClickListener(v -> { show(Screen.JOBS); refresh(); });
        }
    }

    /** The step after this one that is not done yet (the server still decides whether it may be recorded now). */
    static int nextAfter(PhoneBlock.Card c, int seq) {
        for (Map<String, String> s : c.steps) {
            int n = PhoneBlock.intOf(s.get("step"));
            String st = s.get("state");
            if (n > seq && !"done".equals(st) && !"waiting".equals(st)) return n;
        }
        return 0;
    }

    // ----- home: My home -----
    private void showHome() {
        LinearLayout bottom = column(0);
        LinearLayout col = page("My home", bottom);
        outboxLine(col);
        if (error != null) Ui.withMark(text(col, error, Ui.BODY, Ui.INK), Ui.OPEN);
        for (PortalClient.Req r : requests) {
            if (!ready.contains(r.key)) continue;
            LinearLayout card = column(0);
            card.setPadding(0, dp(4), 0, dp(Ui.STEP));
            card.setBackground(new android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(Ui.SELECTED), rule(), null));
            TextView q = Ui.withMark(text(card, "Is the " + roomOf(r) + " repair fixed?", Ui.TITLE_S, Ui.INK), Ui.FIXING_EDGE);
            q.setTypeface(Ui.BOLD);
            text(card, "The repair was checked and signed off. Tell us if it is fixed.", Ui.BODY, Ui.INK);
            TextView go = Ui.strong(text(card, "Answer for " + roomOf(r), Ui.BODY, Ui.INK));
            go.setPaintFlags(go.getPaintFlags() | android.graphics.Paint.UNDERLINE_TEXT_FLAG);
            go.setMinHeight(dp(48));
            go.setGravity(Gravity.CENTER_VERTICAL);
            card.setContentDescription("Is the " + roomOf(r) + " repair fixed? Opens the question.");
            card.setFocusable(true);
            card.setOnClickListener(v -> { asking = r; show(Screen.ASK); });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
            lp.topMargin = dp(8);
            col.addView(card, lp);
        }
        TextView h = text(col, requests.isEmpty() ? "Your requests show here." : requests.size() == 1 ? "You reported 1 problem." : "You reported " + requests.size() + " problems.", Ui.TITLE_S, Ui.INK);
        h.setTypeface(Ui.BOLD);
        h.setPadding(0, dp(20), 0, dp(4));
        h.setAccessibilityHeading(true);
        if (requests.isEmpty()) text(col, loading ? "Loading your requests." : "Nothing reported yet. Report a problem and it shows here.", Ui.BODY, Ui.SUBTLE);
        for (PortalClient.Req r : requests) {
            String w = words.getOrDefault(r.key, "Reported");
            String changed = r.changed > 0 ? "Changed " + Waiting.spoken(Waiting.age(r.changed, System.currentTimeMillis())) + " ago" : "";
            LinearLayout row = row(r.key, roomOf(r), w, changed);
            row.setContentDescription(roomOf(r) + ". " + w + ". " + changed + ". Opens it in the browser.");
            row.setOnClickListener(v -> { try { open(client().webUrl(r)); } catch (Exception ignored) { } });
            col.addView(row);
        }
        Button report = button(bottom, "Report a problem", true);
        report.setContentDescription("Report a problem in your home. Opens the camera.");
        report.setOnClickListener(v -> { room = null; said = ""; danger = null; px = py = -1; asking = null; camera(Screen.PIN); });
        Button pick = galleryButton(bottom, Screen.PIN, "Report a problem with a photo from the gallery");
        pick.setText("Report from a gallery photo");
        pick.setOnClickListener(v -> { room = null; said = ""; danger = null; px = py = -1; asking = null; gallery(Screen.PIN); });
    }

    /** A photo's stamp: what it is, when, and who took it (the signed-in person's name before the @; a demo name in samples). */
    private String stamp(String what, String at) {
        String who = sample ? (crewMode ? "Ana Ruiz" : "Maya Chen") : "";
        if (!sample && secrets.email() != null) { int i = secrets.email().indexOf('@'); if (i > 0) who = secrets.email().substring(0, i); }
        StringBuilder b = new StringBuilder();
        for (String part : new String[]{what, Ui.when(at), who}) if (part != null && !part.isEmpty()) b.append(b.length() == 0 ? "" : ", ").append(part);
        return b.toString();
    }

    /** The room from the report's summary ("Kitchen: water under the sink"), else the summary itself. */
    static String roomOf(PortalClient.Req r) {
        int at = r.summary.indexOf(':');
        return at > 0 && at < 30 ? r.summary.substring(0, at) : r.summary.length() > 40 ? r.summary.substring(0, 40) : r.summary;
    }

    private void open(String url) {
        try { startActivity(MainActivity.browserIntent(getPackageManager(), url)); } catch (Exception e) { setStatus("No browser on this phone opens it."); }
    }

    // ----- home: mark the spot -----
    private void showPin() {
        LinearLayout bottom = column(0);
        LinearLayout col = page("Where is the problem?", bottom);
        PinImageView photo = new PinImageView(this);
        photo.setImageBitmap(bmp);
        photo.px = px;
        photo.py = py;
        photo.setContentDescription(px < 0 ? "Photo: tap where the problem is." : "Photo with the problem marked. Tap again to move the mark.");
        photo.setOnClickListener(v -> { px = photo.px; py = photo.py; });
        photo.setBackgroundColor(Ui.SUNKEN);
        col.addView(photo, new LinearLayout.LayoutParams(-1, dp(380)));
        text(col, "Tap the photo where the problem is.", Ui.SMALL, Ui.SUBTLE);
        pickedLine(col);
        statusView = text(col, "", Ui.BODY, Ui.OPEN_TEXT);
        galleryButton(col, Screen.PIN, "Choose another photo from the gallery");
        LinearLayout row = new LinearLayout(this);
        Button again = button(null, "Retake", false);
        again.setOnClickListener(v -> camera(Screen.PIN));
        Button next = button(null, "Mark this spot", true);
        next.setOnClickListener(v -> { px = photo.px; py = photo.py; if (px < 0) { setStatus("Tap the photo where the problem is."); return; } part = 0; show(Screen.WORDS); });
        row.addView(again, new LinearLayout.LayoutParams(0, dp(64), 1));
        LinearLayout.LayoutParams nl = new LinearLayout.LayoutParams(0, dp(64), 2);
        nl.leftMargin = dp(10);
        row.addView(next, nl);
        bottom.addView(row);
    }

    // ----- home: room, then words, then dangerous? (a report, one per screen), or what is still wrong (an answer of No) -----
    private void showWords() {
        boolean report = asking == null;
        LinearLayout bottom = column(0);
        if (report && part == 0) {
            LinearLayout col = page("Which room is it in?", null); // a room tap moves on, so no pinned button
            LinearLayout line = null;
            for (int i = 0; i < ROOMS.length; i++) {
                if (i % 2 == 0) { line = new LinearLayout(this); col.addView(line, new LinearLayout.LayoutParams(-1, -2)); }
                String r = ROOMS[i];
                Button b = button(null, r, false);
                boolean on = r.equals(room);
                Ui.choice(b, on);
                b.setContentDescription(r + (on ? ", selected" : ""));
                b.setOnClickListener(v -> { room = r; part = 1; show(Screen.WORDS); });
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(64), 1);
                lp.topMargin = dp(8);
                if (i % 2 == 1) lp.leftMargin = dp(10);
                line.addView(b, lp);
            }
            return;
        }
        if (report && part == 2) {
            LinearLayout col = page("Is it dangerous right now?", bottom);
            dangerQuestion(col);
            statusView = text(col, "", Ui.BODY, Ui.OPEN_TEXT);
            Button send = button(bottom, "Send the report", true);
            send.setOnClickListener(v -> sendReport());
            return;
        }
        LinearLayout col = page(report ? "What is wrong?" : "What is still wrong?", bottom);
        EditText note = field(col, null, said);
        note.setHint(report ? "For example: water under the kitchen sink" : "For example: it still drips when the tap runs");
        note.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        note.setMaxLines(3);
        talk = button(col, "Hold to talk", false);
        Ui.outline(talk);
        talk.setContentDescription("Hold to talk. Say what is wrong. Double tap to start or stop.");
        holdToTalk(talk, w -> { said = (note.getText().toString().trim() + " " + w).trim(); show(Screen.WORDS); });
        note.addTextChangedListener(new android.text.TextWatcher() {
            public void beforeTextChanged(CharSequence s, int a, int b, int c) { }
            public void onTextChanged(CharSequence s, int a, int b, int c) { said = s.toString(); }
            public void afterTextChanged(android.text.Editable e) { }
        });
        statusView = text(col, "", Ui.BODY, Ui.OPEN_TEXT);
        Button send = button(bottom, report ? "Next" : "Send: it is not fixed", true);
        send.setContentDescription(report ? "Next: is it dangerous right now?" : "Send: it is not fixed");
        send.setOnClickListener(v -> {
            if (!report) { sendAnswer(false); return; }
            String need = Flow.reportGate(1, room, said, danger);
            if (need != null) { setStatus(need); return; }
            part = 2;
            show(Screen.WORDS);
        });
    }

    private void dangerQuestion(LinearLayout col) {
        LinearLayout yn = new LinearLayout(this);
        col.addView(yn, new LinearLayout.LayoutParams(-1, -2));
        for (boolean yes : new boolean[]{true, false}) {
            Button b = button(null, yes ? "Yes" : "No", false);
            boolean on = danger != null && danger == yes;
            Ui.choice(b, on);
            b.setContentDescription((yes ? "Yes, it is dangerous right now" : "No, it is not dangerous right now") + (on ? ", selected" : ""));
            b.setOnClickListener(v -> { danger = yes; show(Screen.WORDS); });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(64), 1);
            if (!yes) lp.leftMargin = dp(10);
            yn.addView(b, lp);
        }
    }

    /** The report's request text: the room first (the server reads the room from the words), then the words. */
    static String[] reportText(String room, String said, boolean danger) {
        String w = said.trim();
        String summary = room + ": " + (w.length() > 60 ? w.substring(0, 60) : w);
        String description = w + "\n\nRoom: " + room + ". " + (danger ? "Dangerous right now: yes, it is not safe." : "Dangerous right now: no.") + "\nSent from the SmartSnagFix phone app.";
        return new String[]{summary, description};
    }

    private void sendReport() {
        String need = Flow.reportGate(2, room, said, danger);
        if (need != null) { setStatus(need); return; }
        if (reportType == null && !sample) { setStatus("This site has no way to report a problem yet. Ask the site office."); return; }
        String id = PhoneBlock.newId();
        String[] t = reportText(room, said, danger);
        final String pickedWords = fromGallery ? Picked.words(takenAt, java.time.ZoneId.systemDefault()) : null;
        if (pickedWords != null) t[1] += "\n" + pickedWords;
        byte[] photo = Shot.fit(Shot.marked(bmp, px, py, getResources().getDisplayMetrics().density), 0);
        final boolean warn = danger;
        setStatus("Sending");
        io.execute(() -> {
            boolean queued = true;
            try {
                JSONObject it = Outbox.item(id, "report", null, reportType == null ? "0" : reportType[0], null, room + ", report")
                        .put("requestTypeId", reportType == null ? "0" : reportType[1]).put("summary", t[0]).put("description", t[1]).put("taken", takenAt).put("picked", pickedWords);
                outbox.add(it, photo);
                if (!sample) outbox.sendAll(client());
                queued = outbox.list().stream().anyMatch(x -> id.equals(x.optString("id")));
            } catch (Exception ignored) { }
            final boolean q = queued;
            runOnUiThread(() -> {
                doneText = q ? "Kept on this phone. It sends when there is signal." : "Your report is sent. The site team will look at it.";
                doneWarn = warn ? "Make it safe first. Turn off the water or power if you can, and call the site office." : null;
                show(Screen.DONE);
            });
        });
    }

    // ----- home: Is it fixed? -----
    private void showAsk() {
        LinearLayout bottom = column(0);
        LinearLayout col = page("Is it fixed?", bottom);
        java.io.File f = outbox.lastPhoto(asking.key);
        Bitmap b = sampleThumbs.containsKey(asking.key) ? sampleThumbs.get(asking.key) : f.exists() ? BitmapFactory.decodeFile(f.getPath()) : null;
        if (b != null) {
            ImageView img = new ImageView(this);
            img.setImageBitmap(b);
            img.setScaleType(ImageView.ScaleType.FIT_CENTER);
            View shown = Ui.stamped(this, img, stamp(roomOf(asking), asking.created > 0 ? java.time.Instant.ofEpochMilli(asking.created).toString() : null));
            shown.setContentDescription("Your photo of the problem");
            col.addView(shown, new LinearLayout.LayoutParams(-1, -2));
        }
        text(col, "The " + roomOf(asking).toLowerCase(java.util.Locale.US) + " repair was checked and signed off by someone who did not do it.", Ui.TITLE_S, Ui.INK);
        statusView = text(col, "", Ui.BODY, Ui.OPEN_TEXT);
        LinearLayout row = new LinearLayout(this);
        Button yes = button(null, "Yes, it is fixed", false);
        Ui.outline(yes);
        yes.setContentDescription("Yes, it is fixed");
        yes.setOnClickListener(v -> sendAnswer(true));
        Button no = button(null, "No", false);
        Ui.outline(no);
        no.setContentDescription("No, it is not fixed. Next, take a photo of what is still wrong.");
        no.setOnClickListener(v -> { said = ""; camera(Screen.WORDS); });
        row.addView(yes, new LinearLayout.LayoutParams(0, dp(64), 1));
        LinearLayout.LayoutParams nl = new LinearLayout.LayoutParams(0, dp(64), 1);
        nl.leftMargin = dp(10);
        row.addView(no, nl);
        bottom.addView(row);
        Button pick = galleryButton(bottom, Screen.WORDS, "No, it is not fixed. Choose a photo of what is still wrong from the gallery.");
        pick.setText("No, choose a photo of it");
        pick.setOnClickListener(v -> { said = ""; gallery(Screen.WORDS); });
    }

    private void sendAnswer(boolean fixed) {
        if (!fixed && said.trim().length() < 5) { setStatus("Say or type what is still wrong, in a few words."); return; }
        if (!fixed && jpeg == null) { setStatus("Take a photo of what is still wrong."); return; }
        String id = PhoneBlock.newId();
        String plain = PhoneBlock.answer(id, fixed, !fixed, fixed ? null : said);
        String body = !fixed && fromGallery ? PhoneBlock.picked(plain, Picked.words(takenAt, java.time.ZoneId.systemDefault()), false) : plain;
        final PortalClient.Req r = asking;
        final byte[] photo = fixed ? null : jpeg;
        setStatus("Sending");
        io.execute(() -> {
            boolean queued = true;
            try {
                outbox.add(Outbox.item(id, "answer", r.key, r.serviceDeskId, body, roomOf(r) + ", is it fixed"), photo);
                if (!sample) outbox.sendAll(client());
                queued = outbox.list().stream().anyMatch(x -> id.equals(x.optString("id")));
            } catch (Exception ignored) { }
            final boolean q = queued;
            runOnUiThread(() -> {
                doneText = q ? "Kept on this phone. It sends when there is signal." : fixed ? "Thank you, it is noted that it is fixed." : "Thank you, it is noted. The site team will look at it again.";
                doneWarn = null;
                ready.remove(r.key);
                show(Screen.DONE);
            });
        });
    }

    private void showDone() {
        LinearLayout bottom = column(0);
        LinearLayout col = page(doneText == null ? "Sent" : doneText, bottom);
        if (doneWarn != null) {
            TextView w = Ui.marked(this, col, doneWarn, Ui.OPEN, Ui.TITLE_S);
            w.setTextColor(Ui.OPEN_TEXT);
        }
        if (bmp != null) {
            PinImageView img = new PinImageView(this); // the numbered mark, as on the pin screen
            img.pinnable = false;
            img.setImageBitmap(bmp);
            if (asking == null) { img.px = px; img.py = py; }
            View f = Ui.stamped(this, img, stamp(null, takenAt));
            f.setContentDescription("The photo you sent");
            col.addView(f, new LinearLayout.LayoutParams(-1, -2));
        }
        Button back = button(bottom, crewMode ? "My jobs" : "My home", true);
        back.setOnClickListener(v -> { asking = null; show(crewMode ? Screen.JOBS : Screen.HOME); refresh(); });
    }

    // ---------- camera ----------
    /** The phone's own camera app writes one file the app hands it; then the photo is made ready and the next screen opens. */
    private void camera(Screen next) {
        afterCamera = next;
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) { requestPermissions(new String[]{Manifest.permission.CAMERA}, CAM_PERM); return; }
        Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, Shot.uri())
                .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try { Shot.file(this).delete(); startActivityForResult(i, CAMERA); } catch (Exception e) { setStatus("No camera app on this phone opens."); }
    }

    /** The system Photo Picker (no storage permission); the picked photo goes the same way as a camera one. */
    private void gallery(Screen next) {
        afterCamera = next;
        try { startActivityForResult(Shot.pickIntent(), PICK); } catch (Exception e) { setStatus("No photo picker opens on this phone. Take the photo instead."); }
    }

    /** "Choose from gallery": plain, under the camera button. */
    private Button galleryButton(LinearLayout parent, Screen next, String spoken) {
        Button b = button(parent, "Choose from gallery", false);
        b.setContentDescription(spoken);
        b.setOnClickListener(v -> gallery(next));
        return b;
    }

    /** Under a picked photo: when it was taken, from the photo itself. Brick red when the record will mark it. */
    private void pickedLine(LinearLayout col) {
        if (!fromGallery) return;
        boolean marked = screen == Screen.CLAIM && step() != null && stepMarked(step());
        TextView t = text(col, Picked.words(takenAt, java.time.ZoneId.systemDefault()) + (marked ? " The site team will see that." : ""), Ui.SMALL, marked ? Ui.INK : Ui.SUBTLE);
        if (marked) Ui.withMark(t, Ui.OPEN);
    }

    /** A picked step photo with no capture time, or older than the step opened, is marked on the record (not blocked). */
    private boolean stepMarked(Map<String, String> s) {
        return Picked.marked(takenAt, Picked.openedMs(s == null ? null : s.get("opened"), job == null ? 0 : job.created));
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == PICK) {
            final android.net.Uri u = res == RESULT_OK && data != null ? data.getData() : null;
            if (u == null) return;
            io.execute(() -> {
                Object[] p = Shot.picked(getContentResolver(), u);
                runOnUiThread(() -> {
                    if (p == null) { setStatus("That photo could not be read. Choose another or take one."); return; }
                    landed((byte[]) p[0], (String) p[1], true);
                });
            });
            return;
        }
        if (req == VIDEO) {
            final android.net.Uri u = res == RESULT_OK && data != null ? data.getData() : null;
            if (u == null) return;
            setStatus("Reading the video");
            io.execute(() -> {
                Object got = VideoCheck.frames(this, u);
                runOnUiThread(() -> {
                    if (got instanceof String) { setStatus((String) got); return; }
                    @SuppressWarnings("unchecked") List<byte[]> f = (List<byte[]>) got;
                    videoFrames = f;
                    show(Screen.VIDEO);
                });
            });
            return;
        }
        if (req != CAMERA || res != RESULT_OK) return;
        final String at = java.time.Instant.now().toString();
        io.execute(() -> {
            byte[] ready1 = null;
            try { ready1 = Shot.prepare(java.nio.file.Files.readAllBytes(Shot.file(this).toPath())); } catch (Exception ignored) { }
            Shot.file(this).delete();
            final byte[] r = ready1;
            runOnUiThread(() -> {
                if (r == null) { setStatus("The photo did not come back from the camera. Take it again."); return; }
                landed(r, at, false);
            });
        });
    }

    /** A ready photo (camera or gallery) goes to the screen that asked for it; on crew evidence, to its slot. */
    private void landed(byte[] r, String at, boolean gallery) {
        Bitmap b = BitmapFactory.decodeByteArray(r, 0, r.length);
        if (afterCamera == Screen.EVIDENCE) {
            Object[] shot = {r, b, at};
            if (toSheet) sheetShot = shot;
            else if (crewShots.size() < PhoneBlock.CREW_PHOTOS_MAX) crewShots.add(shot);
            show(Screen.EVIDENCE);
            return;
        }
        jpeg = r;
        bmp = b;
        takenAt = at;
        fromGallery = gallery;
        if (afterCamera == Screen.PIN) { px = py = -1; }
        show(afterCamera);
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        super.onRequestPermissionsResult(req, perms, res);
        boolean ok = res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED;
        if (req == VID_PERM && ok) recordVideo();
        else if (req == VID_PERM) setStatus("Turn on Camera for this app in Settings to record the video.");
        else if (req == CAM_PERM && ok) camera(afterCamera);
        else if (req == CAM_PERM) setStatus("Turn on Camera for this app in Settings to take the photo.");
        else if (req == MIC_PERM && !ok) setStatus("No microphone, so set the numbers with Less and More.");
    }

    // ---------- hold to talk ----------
    interface Heard { void heard(String words); }

    private void holdToTalk(Button b, Heard h) {
        final long[] down = {0};
        b.setOnTouchListener((v, e) -> {
            if (e.getAction() == MotionEvent.ACTION_DOWN) { down[0] = android.os.SystemClock.uptimeMillis(); startListening(h); }
            else if ((e.getAction() == MotionEvent.ACTION_UP || e.getAction() == MotionEvent.ACTION_CANCEL) && android.os.SystemClock.uptimeMillis() - down[0] > 600 && listening && rec != null) rec.stopListening();
            return true;
        });
        b.setOnClickListener(v -> { if (listening && rec != null) rec.stopListening(); else startListening(h); });
    }

    private void startListening(Heard h) {
        if (listening) return;
        if (!SpeechRecognizer.isRecognitionAvailable(this)) { setStatus("Speech is not available on this phone. Set the numbers with Less and More."); return; }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, MIC_PERM); return; }
        if (rec == null) rec = SpeechRecognizer.createSpeechRecognizer(this);
        rec.setRecognitionListener(new RecognitionListener() {
            @Override public void onResults(Bundle r) {
                ArrayList<String> s = r.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                listeningDone();
                if (s != null && !s.isEmpty()) h.heard(s.get(0));
            }
            @Override public void onError(int e) {
                listeningDone();
                setStatus(e == SpeechRecognizer.ERROR_NO_MATCH || e == SpeechRecognizer.ERROR_SPEECH_TIMEOUT ? "Didn't catch that. Hold to talk and try again." : "Couldn't listen here. Set it by hand.");
            }
            @Override public void onReadyForSpeech(Bundle p) { }
            @Override public void onBeginningOfSpeech() { }
            @Override public void onRmsChanged(float v) { }
            @Override public void onBufferReceived(byte[] b) { }
            @Override public void onEndOfSpeech() { }
            @Override public void onPartialResults(Bundle p) { }
            @Override public void onEvent(int t, Bundle p) { }
        });
        listening = true;
        if (talk != null) { talk.setText("Listening, let go when done."); flat(talk, true); }
        rec.startListening(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-US")
                .putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName()));
    }

    private void stopListening() {
        if (listening && rec != null) rec.cancel();
        listeningDone();
    }

    private void listeningDone() {
        listening = false;
        if (talk != null) { talk.setText(crewMode ? "Say materials and labor" : "Hold to talk"); flat(talk, false); }
    }

    // ---------- small view helpers (the same tokens and controls as the capture app, from Ui) ----------
    private int dp(int v) { return Ui.dp(this, v); }

    private void setStatus(String s) {
        if (statusView == null) return;
        statusView.setTextColor(MainActivity.progress(s) ? Ui.SUBTLE : Ui.OPEN_TEXT); // brick only for a refusal or an error
        statusView.setText(s);
        statusView.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
    }

    private void padForBars(View v) {
        Ui.padForBars(v);
        Ui.bars(this, false);
    }

    private LinearLayout column(int pad) {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setPadding(pad, pad, pad, pad);
        return c;
    }

    private TextView text(ViewGroup parent, CharSequence s, int sp, int color) { return Ui.text(this, parent, s, sp, color); }

    private EditText field(LinearLayout parent, String label, String value) {
        EditText e = new EditText(this);
        e.setId(View.generateViewId());
        if (label != null) Ui.label(this, parent, label, e); // null when the screen's title already asks it
        Ui.field(e);
        e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        e.setText(value == null ? "" : value);
        parent.addView(e, new LinearLayout.LayoutParams(-1, -2));
        return e;
    }

    private GradientDrawable box(int fill, int stroke) { return Ui.box(this, fill, stroke); }

    /** A row's hairline under it only. */
    private android.graphics.drawable.Drawable rule() { return Ui.ruleUnder(this); }

    /** Solid ink while on (listening), else a plain control among equals. */
    private void flat(Button b, boolean filled) { Ui.choice(b, filled); }

    /** 56 dp tall; the one solid ink button or a text button; added full width when a parent is given. */
    private Button button(ViewGroup parent, String s, boolean primary) { return Ui.button(this, parent, s, primary, Ui.ACTION); }
}
