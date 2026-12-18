package com.handoverlens.capture;

import android.app.Activity;
import android.content.Context;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.graphics.drawable.RippleDrawable;
import android.graphics.drawable.StateListDrawable;
import android.os.Build;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * The drawing sheet on the phone (ssf-redesign docs/DESIGN_SPEC.md): the one theme source every screen reads.
 * Colors come from res/values(-night)/colors.xml, so the system's dialogs share them; type, spacing and corners are here.
 * Ink on cool paper, ink as the one accent, three state colors that never decorate, hairline rules, no shadow.
 */
final class Ui {
    private Ui() { }

    // Colors, read per activity so light and dark both follow the phone's setting.
    static int BG, RAISED, SUNKEN, INK, SUBTLE, SUBTLEST, ON_INK, BORDER, BORDER_BOLD, SELECTED, STAMP, ON_STAMP,
            FIXING, FIXING_EDGE, FIXING_TEXT, OPEN, OPEN_TEXT, VERIFIED, VERIFIED_TEXT;
    static boolean dark;
    static Typeface SANS = Typeface.DEFAULT, BOLD = Typeface.DEFAULT_BOLD, HEAVY = Typeface.DEFAULT_BOLD, MONO = Typeface.MONOSPACE, MONO_BOLD = Typeface.MONOSPACE;

    // Type scale in sp: the one sentence at display size, at least twice the body. Large font settings scale all of it.
    static final int DISPLAY = 32, TITLE = 22, TITLE_S = 17, BODY = 16, SMALL = 14, CAPTION = 13, NUM = 32;
    // Spacing in dp: a 16 dp gutter, 8 dp steps; controls at least 56 dp tall (48 is the floor), the mark 10 dp.
    static final int GUTTER = 16, STEP = 8, ACTION = 56, MARK = 10;
    // Corners: 0 for layout, photos and sheets, 2 dp for controls.
    static final int R_CONTROL = 2;

    /** Fixed light values for what is burned into a sent photo: the photo looks the same on every phone and theme. */
    static final int PHOTO_PIN = 0xFFB3261E, PHOTO_EDGE = 0xFFF3F5F6;
    /** Over the live camera (always dark): the stage behind the preview, brick that reads on the stamp, a press tint. */
    static final int CAMERA_BG = 0xFF000000, ON_STAMP_OPEN = 0xFFE5776D, PRESS_ON_STAMP = 0x33F3F5F6;

    static void load(Context c) {
        BG = c.getColor(R.color.bg); RAISED = c.getColor(R.color.raised); SUNKEN = c.getColor(R.color.sunken);
        INK = c.getColor(R.color.ink); SUBTLE = c.getColor(R.color.subtle); SUBTLEST = c.getColor(R.color.subtlest);
        ON_INK = c.getColor(R.color.on_ink); BORDER = c.getColor(R.color.border); BORDER_BOLD = c.getColor(R.color.border_bold);
        SELECTED = c.getColor(R.color.selected); STAMP = c.getColor(R.color.stamp); ON_STAMP = c.getColor(R.color.on_stamp);
        FIXING = c.getColor(R.color.fixing); FIXING_EDGE = c.getColor(R.color.fixing_edge); FIXING_TEXT = c.getColor(R.color.fixing_text);
        OPEN = c.getColor(R.color.open); OPEN_TEXT = c.getColor(R.color.open_text);
        VERIFIED = c.getColor(R.color.verified); VERIFIED_TEXT = c.getColor(R.color.verified_text);
        dark = (c.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        try {
            Typeface sans = c.getResources().getFont(R.font.sans), mono = c.getResources().getFont(R.font.mono);
            SANS = Typeface.create(sans, 400, false);
            BOLD = Typeface.create(sans, 700, false);
            HEAVY = Typeface.create(sans, 800, false);
            MONO = Typeface.create(mono, 400, false);
            MONO_BOLD = Typeface.create(mono, 700, false);
        } catch (Exception e) { // the system font at the same scale
            SANS = Typeface.DEFAULT; BOLD = HEAVY = Typeface.DEFAULT_BOLD; MONO = MONO_BOLD = Typeface.MONOSPACE;
        }
    }

    /** Every color the screens use (SelfCheck: no pure white, no blue field). */
    static int[] palette() {
        return new int[]{BG, RAISED, SUNKEN, INK, SUBTLE, SUBTLEST, ON_INK, BORDER, BORDER_BOLD, STAMP, ON_STAMP, FIXING, FIXING_EDGE, FIXING_TEXT, OPEN, OPEN_TEXT, VERIFIED, VERIFIED_TEXT};
    }

    static int dp(Context c, float v) { return Math.round(v * c.getResources().getDisplayMetrics().density); }

    // ---------- type ----------
    static TextView text(Context c, ViewGroup parent, CharSequence s, int sp, int color) {
        TextView t = new TextView(c);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        t.setTypeface(SANS);
        t.setLineSpacing(0, sp >= TITLE ? 1.1f : 1.3f);
        t.setPadding(0, dp(c, 4), 0, dp(c, 4));
        if (parent != null) parent.addView(t);
        return t;
    }

    /** The one sentence of a screen: display size, weight 800, a heading for TalkBack. */
    static TextView display(TextView t) {
        t.setTextSize(DISPLAY);
        t.setTypeface(HEAVY);
        t.setLineSpacing(0, 1.1f);
        t.setTextColor(INK);
        t.setAccessibilityHeading(true);
        return t;
    }

    static TextView strong(TextView t) { t.setTypeface(BOLD); return t; }

    static TextView mono(TextView t) { t.setTypeface(MONO); return t; }

    // ---------- status: a square mark and one word, never a pill ----------
    /** The 10 dp square in a state color; 0 draws it in outline (a step not reached, a word with no state). */
    static Drawable mark(Context c, int color) {
        GradientDrawable d = new GradientDrawable();
        d.setSize(dp(c, MARK), dp(c, MARK));
        if (color == 0) { d.setColor(0); d.setStroke(dp(c, 1.5f), SUBTLEST); } else d.setColor(color);
        return d;
    }

    /** A mark, then the word in ink. Words go brick only on a refusal, an error or a safety line; a state's color is on its mark. */
    static TextView marked(Context c, ViewGroup parent, String word, int color, int sp) {
        TextView t = text(c, parent, word, sp, INK);
        t.setTypeface(BOLD);
        return withMark(t, color);
    }

    /** Puts the square mark before the text, centered on its first line however many lines follow. */
    static TextView withMark(TextView t, int color) {
        Drawable m = mark(t.getContext(), color);
        m.setBounds(0, 0, dp(t.getContext(), MARK), dp(t.getContext(), MARK));
        android.text.SpannableStringBuilder b = new android.text.SpannableStringBuilder(" \u2002").append(t.getText());
        b.setSpan(new android.text.style.ImageSpan(m, android.text.style.DynamicDrawableSpan.ALIGN_CENTER), 0, 1, 0);
        // Wrapped lines start under the words, not under the mark.
        int hang = dp(t.getContext(), MARK) + Math.round(t.getPaint().measureText("\u2002"));
        b.setSpan(new android.text.style.LeadingMarginSpan.Standard(0, hang), 0, b.length(), android.text.Spanned.SPAN_INCLUSIVE_INCLUSIVE);
        CharSequence spoken = t.getText();
        t.setText(b);
        if (t.getContentDescription() == null) t.setContentDescription(spoken);
        return t;
    }

    /** The state behind a status word: proven green, held ochre, refused or open brick; 0 for none. */
    static int stateOf(String word) {
        if (word == null) return 0;
        switch (word) {
            case "Proven": case "Done": case "Still fixed": return VERIFIED;
            case "Open": case "Came back": case "Take again": case "Fix the numbers": case "Not fixed": return OPEN;
            case "Being fixed": case "Ready to sign": case "Reported": case "Already reported": case "Being checked": case "Waiting on you":
            case "Triage": case "Video check": case "Check": case "Sign": case "Next": return FIXING_EDGE;
            default: return 0;
        }
    }

    // ---------- controls ----------
    static GradientDrawable box(Context c, int fill, int stroke) {
        GradientDrawable d = new GradientDrawable();
        d.setCornerRadius(dp(c, R_CONTROL));
        d.setColor(fill);
        if (stroke != 0) d.setStroke(dp(c, 1), stroke);
        return d;
    }

    private static Drawable pressable(Context c, Drawable face) {
        return new RippleDrawable(ColorStateList.valueOf(dark ? 0x33DDE2E5 : 0x2213171A), face, face == null ? new ColorDrawable(0xFF000000) : null);
    }

    static Button button(Context c, ViewGroup parent, String s, boolean primary, int heightDp) {
        Button b = new Button(c);
        b.setText(s);
        b.setAllCaps(false);
        b.setTextSize(TITLE_S);
        b.setTypeface(BOLD);
        b.setGravity(Gravity.CENTER);
        b.setMinHeight(dp(c, Math.max(48, heightDp)));
        b.setMinimumHeight(dp(c, Math.max(48, heightDp)));
        b.setPadding(dp(c, GUTTER), 0, dp(c, GUTTER), 0);
        b.setStateListAnimator(null);
        b.setElevation(0);
        if (primary) filled(b); else textButton(b);
        if (parent != null) {
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, dp(c, Math.max(48, heightDp)));
            lp.topMargin = dp(c, STEP);
            parent.addView(b, lp);
        }
        return b;
    }

    /** The one solid ink button on a screen. */
    static void filled(Button b) {
        Context c = b.getContext();
        StateListDrawable face = new StateListDrawable();
        face.addState(new int[]{-android.R.attr.state_enabled}, box(c, SUBTLEST, 0));
        face.addState(new int[]{}, box(c, INK, 0));
        b.setBackground(pressable(c, face));
        b.setTextColor(new ColorStateList(new int[][]{{-android.R.attr.state_enabled}, {}}, new int[]{(ON_INK & 0x00FFFFFF) | 0x99000000, ON_INK}));
        b.setPaintFlags(b.getPaintFlags() & ~Paint.UNDERLINE_TEXT_FLAG);
    }

    /** The other choice: ink words, underlined as a link, no box. */
    static void textButton(Button b) {
        b.setBackground(pressable(b.getContext(), null));
        b.setTextColor(INK);
        b.setPaintFlags(b.getPaintFlags() | Paint.UNDERLINE_TEXT_FLAG);
    }

    /** A control among equals (an answer, a room, Less and More, Hold to talk): a 1 dp rule, 2 dp corners. */
    static void outline(Button b) {
        Context c = b.getContext();
        b.setBackground(pressable(c, box(c, 0, SUBTLEST)));
        b.setTextColor(INK);
        b.setPaintFlags(b.getPaintFlags() & ~Paint.UNDERLINE_TEXT_FLAG);
    }

    /** One of a set: the picked one gets a 2 dp ink frame, a quiet ink tint and weight 800; solid ink stays the screen's one action. */
    static void choice(Button b, boolean on) {
        outline(b);
        if (!on) { b.setTypeface(BOLD); return; }
        Context c = b.getContext();
        GradientDrawable d = box(c, SELECTED, 0);
        d.setStroke(dp(c, 2), INK);
        b.setBackground(pressable(c, d));
        b.setTypeface(HEAVY);
    }

    /** A form field: raised paper, a 1 dp rule, ink and 2 dp when focused. */
    static void field(EditText e) {
        Context c = e.getContext();
        e.setTextSize(BODY);
        e.setTypeface(SANS);
        e.setTextColor(INK);
        e.setHintTextColor(SUBTLEST);
        e.setMinHeight(dp(c, ACTION));
        e.setPadding(dp(c, 14), dp(c, 12), dp(c, 14), dp(c, 12));
        StateListDrawable s = new StateListDrawable();
        GradientDrawable focus = box(c, RAISED, 0);
        focus.setStroke(dp(c, 2), INK);
        s.addState(new int[]{android.R.attr.state_focused}, focus);
        s.addState(new int[]{}, box(c, RAISED, SUBTLEST));
        e.setBackground(s);
    }

    /** A visible label above an input, tied to it for TalkBack. */
    static TextView label(Context c, ViewGroup parent, String s, View input) {
        TextView l = text(c, parent, s, SMALL, INK);
        l.setTypeface(BOLD);
        l.setPadding(0, dp(c, GUTTER), 0, dp(c, 6));
        if (input != null) l.setLabelFor(input.getId());
        return l;
    }

    /** A tappable text announced by TalkBack as a button. */
    static void asButton(View v) {
        v.setAccessibilityDelegate(new View.AccessibilityDelegate() {
            @Override public void onInitializeAccessibilityNodeInfo(View host, android.view.accessibility.AccessibilityNodeInfo info) {
                super.onInitializeAccessibilityNodeInfo(host, info);
                info.setClassName(Button.class.getName());
            }
        });
    }

    // ---------- structure ----------
    /** A hairline under a row (structure only, exempt from contrast), over the given fill. */
    static LayerDrawable ruleUnder(Context c) {
        LayerDrawable under = new LayerDrawable(new Drawable[]{new ColorDrawable(0), new ColorDrawable(BORDER)});
        under.setLayerGravity(1, Gravity.BOTTOM | Gravity.FILL_HORIZONTAL);
        under.setLayerHeight(1, dp(c, 1));
        return under;
    }

    /** A hairline above (the pinned action bar's top edge). */
    static LayerDrawable ruleOver(Context c) {
        LayerDrawable over = new LayerDrawable(new Drawable[]{new ColorDrawable(BG), new ColorDrawable(BORDER)});
        over.setLayerGravity(1, Gravity.TOP | Gravity.FILL_HORIZONTAL);
        over.setLayerHeight(1, dp(c, 1));
        return over;
    }

    /** A 3 dp bar in a state color down the left edge: the exception block (held money, a refusal), no box. */
    static LayerDrawable sideRule(Context c, int color) {
        LayerDrawable d = new LayerDrawable(new Drawable[]{new ColorDrawable(0), new ColorDrawable(color)});
        d.setLayerGravity(1, Gravity.START | Gravity.FILL_VERTICAL);
        d.setLayerWidth(1, dp(c, 3));
        return d;
    }

    /** A photo with its stamp burned on the lower edge in Mono (step, time): the proof, square corners. */
    static FrameLayout stamped(Context c, View photo, String stamp) {
        FrameLayout f = new FrameLayout(c);
        // The inner frame hugs the fitted photo, so the stamp sits on the picture and not in the letterbox.
        FrameLayout hug = new FrameLayout(c) {
            @Override protected void onMeasure(int ws, int hs) {
                Drawable d = photo instanceof android.widget.ImageView ? ((android.widget.ImageView) photo).getDrawable() : null;
                int iw = d == null ? 0 : d.getIntrinsicWidth(), ih = d == null ? 0 : d.getIntrinsicHeight();
                int w = View.MeasureSpec.getSize(ws), h = View.MeasureSpec.getSize(hs);
                if (iw <= 0 || ih <= 0 || w == 0) { super.onMeasure(ws, hs); return; }
                if (View.MeasureSpec.getMode(hs) == View.MeasureSpec.UNSPECIFIED) h = w * ih / iw;
                float k = Math.min(w / (float) iw, h / (float) ih); // fit, scaling up as well as down
                super.onMeasure(View.MeasureSpec.makeMeasureSpec(Math.round(iw * k), View.MeasureSpec.EXACTLY),
                        View.MeasureSpec.makeMeasureSpec(Math.round(ih * k), View.MeasureSpec.EXACTLY));
            }
        };
        hug.addView(photo, new FrameLayout.LayoutParams(-1, -1));
        f.addView(hug, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));
        if (stamp != null && !stamp.isEmpty()) {
            TextView s = text(c, null, stamp, CAPTION, ON_STAMP);
            s.setTypeface(MONO);
            s.setBackgroundColor(STAMP);
            s.setPadding(dp(c, STEP), dp(c, 4), dp(c, STEP), dp(c, 4));
            s.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
            hug.addView(s, new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.START));
        }
        return f;
    }

    /** "Dec 1, 4:05 PM" for a stamp, from an ISO instant; empty when there is none. */
    static String when(String iso) {
        if (iso == null || iso.isEmpty()) return "";
        try {
            return java.time.format.DateTimeFormatter.ofPattern("MMM d, h:mm a", java.util.Locale.US)
                    .format(java.time.Instant.parse(iso).atZone(java.time.ZoneId.systemDefault()));
        } catch (Exception e) { return ""; }
    }

    // ---------- window ----------
    /** Edge to edge: content clear of the system bars, the cutout and the keyboard. */
    static void padForBars(View v) {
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

    /** Dark bar icons on paper, light ones in dark mode and over the camera. */
    static void bars(Activity a, boolean overCamera) {
        if (Build.VERSION.SDK_INT < 30) return;
        WindowInsetsController w = a.getWindow().getInsetsController();
        if (w == null) return;
        int both = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        w.setSystemBarsAppearance(!overCamera && !dark ? both : 0, both);
    }
}
