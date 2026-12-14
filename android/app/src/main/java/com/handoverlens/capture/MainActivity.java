package com.handoverlens.capture;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.speech.RecognizerIntent;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * SmartSnagFix Capture: walk a unit, take a photo, tap where the problem is, say or type what's wrong, pick the
 * trade, send. It lands in Jira as a punch item, routed to the contractor on that floor's work order.
 */
public class MainActivity extends Activity {
    private static final int PHOTO = 1, SPEECH = 2;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private SecretStore secrets;
    private LinearLayout root;
    private Spinner unit, room;
    private Units.Catalog catalog;
    private String trade = "";
    private final List<Button> tradeButtons = new ArrayList<>();
    private PinImageView photoView;
    private EditText note;
    private TextView status;
    private Button askAgent;
    // Paper and ink, as the web app: flat buttons, no shadows.
    private static final int PAPER = 0xFFEFECE5, INK = 0xFF172B4D;
    private Uri photoUri;
    private byte[] jpeg;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        secrets = new SecretStore(this);
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(PAPER);
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int p = dp(18);
        root.setPadding(p, p * 2, p, p);
        scroll.addView(root);
        setContentView(scroll);
        if (secrets.has()) showCapture(); else showSignIn(null);
    }

    // ---------- sign in (once) ----------
    private void showSignIn(String error) {
        root.removeAllViews();
        title("SmartSnagFix Capture");
        text("Sign in to your Atlassian site once. Your API token is encrypted on this phone and only sent to your site. Make one at id.atlassian.com → Security → API tokens.", 14, 0xFF44546F);
        EditText site = field("Site, e.g. your-site.atlassian.net", InputType.TYPE_TEXT_VARIATION_URI, secrets.site());
        EditText email = field("Atlassian email", InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS, secrets.email());
        EditText token = field("API token", InputType.TYPE_TEXT_VARIATION_PASSWORD, "");
        if (error != null) text(error, 14, 0xFFAE2E24);
        Button go = button("Sign in", true);
        go.setOnClickListener(v -> {
            String s = site.getText().toString().trim(), e = email.getText().toString().trim(), t = token.getText().toString().trim();
            if (s.isEmpty() || e.isEmpty() || t.isEmpty()) { (s.isEmpty() ? site : e.isEmpty() ? email : token).setError("Fill this in."); return; }
            go.setEnabled(false);
            io.execute(() -> {
                try {
                    String name = new JiraClient(s, e, t).whoami();
                    secrets.save(s, e, t);
                    runOnUiThread(() -> { showCapture(); say("Signed in as " + name + "."); });
                } catch (Exception ex) {
                    runOnUiThread(() -> showSignIn(ex instanceof java.net.UnknownHostException ? "Can't reach " + s + ". Check the site name and your connection." : ex.getMessage()));
                }
            });
        });
    }

    // ---------- capture ----------
    private void showCapture() {
        root.removeAllViews();
        title("New punch item");
        TextView where = text("Loading your property…", 13, 0xFF44546F);
        label("Unit");
        unit = new Spinner(this);
        root.addView(unit);
        label("Room");
        room = new Spinner(this);
        root.addView(room);
        unit.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override public void onItemSelected(AdapterView<?> a, View v, int pos, long id) {
                Units.Unit u = (Units.Unit) unit.getSelectedItem();
                room.setAdapter(new ArrayAdapter<>(MainActivity.this, android.R.layout.simple_spinner_dropdown_item, u.rooms));
            }
            @Override public void onNothingSelected(AdapterView<?> a) {}
        });
        // Units and rooms come from the SmartSnagFix project in Jira; the demo list is only a fallback.
        io.execute(() -> {
            Units.Catalog found = null;
            try { found = new JiraClient(secrets.site(), secrets.email(), secrets.token()).loadUnits(); } catch (Exception ignored) { }
            final Units.Catalog cat = found != null ? found : Units.demo();
            runOnUiThread(() -> {
                catalog = cat;
                where.setText(cat.fromJira ? cat.name + " · " + cat.units.size() + " units" : "No SmartSnagFix project found: using the built-in demo list.");
                unit.setAdapter(new ArrayAdapter<>(MainActivity.this, android.R.layout.simple_spinner_dropdown_item, cat.units));
            });
        });
        label("Trade");
        LinearLayout row1 = new LinearLayout(this), row2 = new LinearLayout(this);
        root.addView(row1);
        root.addView(row2);
        tradeButtons.clear();
        for (int i = 0; i < Units.TRADES.length; i++) {
            final String t = Units.TRADES[i];
            Button tb = new Button(this);
            tb.setText(Units.TRADE_LABELS[i]);
            tb.setAllCaps(false);
            flat(tb, false);
            tb.setOnClickListener(v -> pickTrade(t));
            tradeButtons.add(tb);
            LinearLayout.LayoutParams tlp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1);
            tlp.setMargins(dp(3), dp(3), dp(3), dp(3));
            (i < 3 ? row1 : row2).addView(tb, tlp);
        }
        Button take = button("Take photo", false);
        take.setOnClickListener(v -> takePhoto());
        photoView = new PinImageView(this);
        root.addView(photoView, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        text("Tap the photo to mark where the problem is.", 13, 0xFF44546F);
        label("What's wrong");
        note = new EditText(this);
        note.setHint("Damp patch at the baseboard by the shower");
        note.setMinLines(2);
        root.addView(note);
        Button speak = button("Say it", false);
        speak.setOnClickListener(v -> listen());
        Button send = button("Send to SmartSnagFix", true);
        send.setOnClickListener(v -> send(send));
        status = text("", 15, INK);
        // After a send: hand the item to the SmartSnagFix agent in Rovo, which reads the photo and asks the follow-ups.
        askAgent = button("", false);
        askAgent.setVisibility(View.GONE);
        Button out = button("Sign out", false);
        out.setOnClickListener(v -> { secrets.clear(); showSignIn(null); });
    }

    private void pickTrade(String t) {
        trade = t;
        for (int i = 0; i < tradeButtons.size(); i++) {
            boolean on = Units.TRADES[i].equals(t);
            flat(tradeButtons.get(i), on);
        }
    }

    private void takePhoto() {
        ContentValues cv = new ContentValues();
        cv.put(MediaStore.Images.Media.DISPLAY_NAME, "handoverlens-" + System.currentTimeMillis() + ".jpg");
        cv.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
        photoUri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv);
        startActivityForResult(new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, photoUri), PHOTO);
    }

    /** The camera was cancelled: remove the empty gallery entry this app made for it. */
    private void dropOriginal() {
        Uri u = photoUri;
        photoUri = null;
        deleteQuietly(u);
    }

    /** Deletes a gallery entry this app inserted (the full-size photo the camera wrote into). */
    private void deleteQuietly(Uri u) {
        if (u == null) return;
        try { getContentResolver().delete(u, null, null); } catch (Exception ignored) { /* already gone, or the user removed it */ }
    }

    private void listen() {
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_PROMPT, "Say what's wrong");
        try { startActivityForResult(i, SPEECH); } catch (Exception e) { say("Speech isn't available on this phone. Type it instead."); }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (res != RESULT_OK) {
            // The camera was cancelled: remove the empty gallery entry this app made for it.
            if (req == PHOTO) dropOriginal();
            return;
        }
        if (req == SPEECH && data != null) {
            ArrayList<String> said = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (said != null && !said.isEmpty()) {
                String cur = note.getText().toString().trim();
                note.setText(cur.isEmpty() ? said.get(0) : cur + " " + said.get(0));
            }
        } else if (req == PHOTO && photoUri != null) {
            final Uri shot = photoUri;
            photoUri = null;
            io.execute(() -> {
                try {
                    byte[] small = shrink(shot);
                    jpeg = small;
                    Bitmap bmp = BitmapFactory.decodeByteArray(small, 0, small.length);
                    runOnUiThread(() -> { photoView.px = -1; photoView.setImageBitmap(bmp); say("Photo ready. Tap it to mark the spot."); });
                } catch (Exception e) {
                    runOnUiThread(() -> say("Couldn't read the photo: " + e.getMessage()));
                } finally {
                    // Only the shrunk copy (no EXIF, no GPS) is kept; the full-size original leaves the phone's gallery.
                    deleteQuietly(shot);
                }
            });
        }
    }

    /** Downscale to 800 px and JPEG under 160 KB, so SmartSnagFix can fingerprint and keep it. */
    private byte[] shrink(Uri uri) throws Exception {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        try (InputStream in = getContentResolver().openInputStream(uri)) { BitmapFactory.decodeStream(in, null, o); }
        int sample = 1;
        while (Math.max(o.outWidth, o.outHeight) / (sample * 2) >= 800) sample *= 2;
        o = new BitmapFactory.Options();
        o.inSampleSize = sample;
        Bitmap b;
        try (InputStream in = getContentResolver().openInputStream(uri)) { b = BitmapFactory.decodeStream(in, null, o); }
        float scale = Math.min(1f, 800f / Math.max(b.getWidth(), b.getHeight()));
        if (scale < 1f) b = Bitmap.createScaledBitmap(b, Math.round(b.getWidth() * scale), Math.round(b.getHeight() * scale), true);
        int q = 80;
        ByteArrayOutputStream out;
        do {
            out = new ByteArrayOutputStream();
            b.compress(Bitmap.CompressFormat.JPEG, q, out);
            q -= 10;
        } while (out.size() > 160_000 && q > 30);
        return out.toByteArray();
    }

    private void send(Button send) {
        String text = note.getText().toString().trim();
        if (trade.isEmpty()) { say("Pick a trade."); return; }
        if (text.length() < 5) { say("Say or type what's wrong (at least a few words)."); return; }
        if (jpeg == null) { say("Take a photo first."); return; }
        if (photoView.px < 0) { say("Tap the photo to mark where the problem is."); return; }
        send.setEnabled(false);
        askAgent.setVisibility(View.GONE);
        say("Sending…");
        if (catalog == null || unit.getSelectedItem() == null) { say("Still loading the units."); return; }
        Units.Unit picked = (Units.Unit) unit.getSelectedItem();
        String u = picked.id, label = picked.label, r = (String) room.getSelectedItem();
        String project = catalog.projectKey;
        io.execute(() -> {
            try {
                JiraClient j = new JiraClient(secrets.site(), secrets.email(), secrets.token());
                String key = j.raise(project, u, label, r, trade, text, photoView.px, photoView.py);
                j.attach(key, jpeg);
                runOnUiThread(() -> {
                    say("Sent " + key + ". SmartSnagFix routes it to the contractor who covers that unit and trade.");
                    String url = j.browseUrl(key);
                    askAgent.setText("Ask SmartSnagFix about " + key);
                    askAgent.setOnClickListener(v -> startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))));
                    askAgent.setVisibility(View.VISIBLE);
                    note.setText("");
                    jpeg = null;
                    photoView.setImageDrawable(null);
                    photoView.px = -1;
                    send.setEnabled(true);
                });
            } catch (Exception e) {
                runOnUiThread(() -> { say("Not sent: " + e.getMessage()); send.setEnabled(true); });
            }
        });
    }

    // ---------- small view helpers ----------
    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
    private void say(String s) { if (status != null) status.setText(s); }
    private void title(String s) { TextView t = text(s, 26, INK); t.setTypeface(Typeface.SERIF, Typeface.ITALIC); }
    private void label(String s) { TextView t = text(s, 13, 0xFF626F86); t.setPadding(0, dp(14), 0, dp(2)); }
    private TextView text(String s, int sp, int color) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        t.setPadding(0, dp(6), 0, dp(6));
        root.addView(t);
        return t;
    }
    private EditText field(String hint, int type, String value) {
        EditText e = new EditText(this);
        e.setHint(hint);
        e.setInputType(InputType.TYPE_CLASS_TEXT | type);
        e.setText(value);
        root.addView(e);
        return e;
    }
    /** Filled ink (primary or picked) or an ink outline on paper; never Material gray, never an elevation shadow. */
    private void flat(Button b, boolean filled) {
        GradientDrawable d = new GradientDrawable();
        d.setCornerRadius(dp(6));
        d.setColor(filled ? INK : PAPER);
        d.setStroke(dp(1), INK);
        b.setBackground(d);
        b.setTextColor(filled ? Color.WHITE : INK);
        b.setStateListAnimator(null);
        b.setElevation(0);
    }

    private Button button(String s, boolean primary) {
        Button b = new Button(this);
        b.setText(s);
        b.setAllCaps(false);
        b.setGravity(Gravity.CENTER);
        b.setMinHeight(dp(52));
        flat(b, primary);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(10);
        root.addView(b, lp);
        return b;
    }
}
