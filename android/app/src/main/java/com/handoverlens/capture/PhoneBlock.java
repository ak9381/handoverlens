package com.handoverlens.capture;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * The phone's words on a JSM request, both ways (docs/contractor-phone-contract.md, sections 3 and 4; the server side is
 * src/core/phoneBlock.ts). The phone writes one SSF1 line in a comment; SmartSnagFix keeps the job card in the crew's
 * request description. One line each, "; " between fields.
 */
final class PhoneBlock {
    static final String SSF = "SSF1";
    private PhoneBlock() { }

    /** A new block id: 16 lower-case letters and digits (the server takes 8 to 32). */
    static String newId() {
        String hex = java.util.UUID.randomUUID().toString().replace("-", "");
        return hex.substring(0, 16);
    }

    static String photoName(String id) { return "ssf-" + id + ".jpg"; }

    /** A value on one SSF1 line: no field separator, no line break, at most 200 characters (field in phoneBlock.ts). */
    static String field(String s) {
        String v = s == null ? "" : s.replaceAll("[;\\r\\n]+", ",").replaceAll("\\s+", " ").trim();
        return v.length() > 200 ? v.substring(0, 200) : v;
    }

    static String num(double v) {
        double r = Math.round(v * 1000) / 1000.0;
        return r == Math.rint(r) ? String.valueOf((long) r) : String.valueOf(r);
    }

    /** A step: the plain sentence, the SSF1 line, and the words said. Null values are left out. */
    static String step(String id, int step, boolean photo, String taken, Integer crew, Double hours, Double materialQty, String materialUnit, Double qty, Double reading, String door, String said) {
        StringBuilder f = new StringBuilder(SSF + " step; id " + id + "; step " + step);
        if (photo) f.append("; photo ").append(photoName(id));
        if (taken != null) f.append("; taken ").append(taken);
        if (crew != null) f.append("; crew ").append(crew);
        if (hours != null) f.append("; hours ").append(num(hours));
        if (materialQty != null) f.append("; material ").append(num(materialQty)).append(materialUnit == null ? "" : " " + field(materialUnit));
        if (qty != null) f.append("; qty ").append(num(qty));
        if (reading != null) f.append("; reading ").append(num(reading));
        if (door != null && !door.trim().isEmpty()) f.append("; door ").append(field(door));
        return "Step " + step + " sent from the SmartSnagFix phone app.\n" + f + saidLine(said);
    }

    // ---------- a critical step's video check (server: src/core/inspection.ts, phoneBlock.ts VideoBlock) ----------

    static final int FRAMES = 6, VIDEO_MAX_S = 30, FRAME_PX = 768, FRAME_BYTES = 170_000;
    static String frameName(String id, int n) { return "ssf-" + id + "-f" + n + ".jpg"; }

    /** The video's frames: the plain sentence, the SSF1 line, and what he said. The video itself stays on the phone. */
    static String video(String id, int step, int frames, String said) {
        return "Video of step " + step + " sent from the SmartSnagFix phone app.\n" + SSF + " video; id " + id + "; step " + step + "; frames " + frames + saidLine(said);
    }

    /** Where to take the frames (ms): the middle of each of n equal parts, so none is the black first frame; 30 s at most. */
    static long[] frameTimesMs(long durationMs, int n) {
        long d = Math.max(0, Math.min(durationMs, VIDEO_MAX_S * 1000L));
        long[] t = new long[n];
        for (int i = 0; i < n; i++) t[i] = Math.round((i + 0.5) * d / n);
        return t;
    }

    /** A step sent back: the site engineer's reason when he rejected it (card "why"), else the plain line. */
    static String redoWords(Map<String, String> s) {
        String why = s == null ? null : s.get("why");
        return why != null && !why.trim().isEmpty() ? "Site engineer: " + why.trim() : "This step was sent back. Take it again.";
    }

    /** The critical step whose video the site engineer waits for (card "video yes"), or 0. */
    static int videoAsk(Card c) {
        for (Map<String, String> s : c.steps) if ("waiting".equals(s.get("state")) && "yes".equals(s.get("video"))) return intOf(s.get("step"));
        return 0;
    }

    /** The critical step whose video was sent and waits for the site engineer (card "video sent"), or 0. */
    static int videoSent(Card c) {
        for (Map<String, String> s : c.steps) if ("waiting".equals(s.get("state")) && "sent".equals(s.get("video"))) return intOf(s.get("step"));
        return 0;
    }

    /** A resident's report photo, after the request is made. */
    static String photo(String id, String taken) {
        return "Photo from the SmartSnagFix phone app.\n" + SSF + " photo; id " + id + "; photo " + photoName(id) + (taken == null ? "" : "; taken " + taken);
    }

    /** "Is it fixed?" Yes, or No with a new photo and the words. */
    static String answer(String id, boolean fixed, boolean photo, String said) {
        return (fixed ? "The owner says it is fixed." : "The owner says it is not fixed.") + "\n" + SSF + " answer; id " + id + "; fixed " + (fixed ? "yes" : "no")
                + (photo ? "; photo " + photoName(id) : "") + saidLine(said);
    }

    /**
     * A gallery photo on a block (section 6): its line after the lead sentence, so people see it on the request, and
     * "picked gallery" on the SSF1 line when the photo has no capture time or is older than the step. words null: as is.
     */
    static String picked(String body, String words, boolean mark) {
        if (words == null) return body;
        String[] l = body.split("\n", 3);
        return l[0] + " " + words + "\n" + l[1] + (mark ? "; picked gallery" : "") + (l.length > 2 ? "\n" + l[2] : "");
    }

    // ---------- crew evidence: "show the workers" (section 11) ----------

    static final int CREW_PHOTOS_MAX = 3, NOTE_MAX = 300, NAMES_MAX = 50;
    static String crewPhotoName(String id, int n) { return n <= 1 ? photoName(id) : "ssf-" + id + "-" + n + ".jpg"; }
    static String sheetName(String id) { return "ssf-" + id + "-sheet.jpg"; }

    /** "Nov 25" for a site day; the day as is when it is not a date. */
    static String shortDay(String day) {
        try { return java.time.LocalDate.parse(day).format(java.time.format.DateTimeFormatter.ofPattern("MMM d", Locale.US)); }
        catch (Exception e) { return day == null ? "" : day; }
    }

    /**
     * Crew evidence for one labor day, as formatBlock writes a crew block. taken[i] is crew photo i+1's time (null: none);
     * sheet: a sign-in sheet or gate log photo was added. names as names() gives them; note null or blank: none.
     */
    static String crew(String id, String day, String[] taken, boolean sheet, String sheetTaken, List<String> names, String note) {
        StringBuilder f = new StringBuilder(SSF + " crew; id " + id + "; day " + day);
        for (int i = 0; i < taken.length; i++) {
            String n = i == 0 ? "" : String.valueOf(i + 1);
            f.append("; photo").append(n).append(' ').append(crewPhotoName(id, i + 1));
            if (taken[i] != null && !taken[i].isEmpty()) f.append("; taken").append(n).append(' ').append(taken[i]);
        }
        if (sheet) {
            f.append("; sheet ").append(sheetName(id));
            if (sheetTaken != null && !sheetTaken.isEmpty()) f.append("; sheettaken ").append(sheetTaken);
        }
        List<String> nm = new ArrayList<>();
        for (String x : names) nm.add(field(x).replace(',', ' '));
        f.append("; names ").append(String.join(", ", nm));
        if (note != null && !note.trim().isEmpty()) f.append("; note ").append(field(note));
        return "Crew evidence for " + shortDay(day) + " sent from the SmartSnagFix phone app.\n" + f;
    }

    /** The names typed in one field: split on commas and line breaks, at most 40 letters each, no repeats, at most 50 (evidenceNames). */
    static List<String> names(String raw) {
        List<String> out = new ArrayList<>();
        java.util.Set<String> seen = new java.util.HashSet<>();
        for (String x : (raw == null ? "" : raw).split("[,\\n]")) {
            String n = x.trim().replaceAll("\\s+", " ");
            if (n.length() > 40) n = n.substring(0, 40);
            if (!n.isEmpty() && seen.add(lower(n))) out.add(n);
        }
        return out.size() > NAMES_MAX ? out.subList(0, NAMES_MAX) : out;
    }

    /** The ask on a labor line: "2 workers not seen on site on Nov 25. Show who worked." */
    static String askText(int notSeen, String day) {
        return notSeen + (notSeen == 1 ? " worker" : " workers") + " not seen on site on " + shortDay(day) + ".";
    }

    /** "$640 withheld." in the line's currency (money in src/core/bill.ts: cents only when there are any); null without an amount. */
    static String withheldText(String withheld, String currency) {
        Double v = dbl(withheld);
        if (v == null) return null;
        boolean whole = Math.round(v * 100) % 100 == 0;
        String cur = currency == null || currency.isEmpty() ? "USD" : currency;
        try {
            java.text.NumberFormat f = java.text.NumberFormat.getCurrencyInstance(Locale.US);
            f.setCurrency(java.util.Currency.getInstance(cur));
            f.setMinimumFractionDigits(whole ? 0 : 2);
            f.setMaximumFractionDigits(whole ? 0 : 2);
            return f.format(v) + " is withheld.";
        } catch (Exception e) {
            return cur + " " + String.format(Locale.US, whole ? "%.0f" : "%.2f", v) + " is withheld.";
        }
    }

    /** The state line under the ask: waiting is being reviewed, rejected says why; open says nothing. */
    static String laborState(String state, String reason) {
        if ("waiting".equals(state)) return "Your evidence is with the site engineer for review.";
        if ("rejected".equals(state)) return reason == null || reason.isEmpty() ? "The site engineer did not accept it." : "The site engineer did not accept it: " + reason.substring(0, 1).toLowerCase(Locale.US) + reason.substring(1) + (reason.endsWith(".") ? "" : ".");
        return null;
    }

    /** The crew may send evidence on an open or rejected line, never while one waits. */
    static boolean canShow(String state) { return "open".equals(state) || "rejected".equals(state); }

    /** The server marks a crew photo whose capture date (this phone's zone here) is not the day, or that has none. */
    static String markText(String taken, String day, java.time.ZoneId zone) {
        if (taken == null || taken.isEmpty()) return "No capture date, so it is marked.";
        try { return java.time.Instant.parse(taken).atZone(zone).toLocalDate().toString().equals(day) ? null : "Taken on another day, so it is marked."; }
        catch (Exception e) { return "No capture date, so it is marked."; }
    }

    private static String saidLine(String said) {
        if (said == null || said.trim().isEmpty()) return "";
        String s = said.replaceAll("\\s+", " ").trim();
        return "\nSaid: " + (s.length() > 500 ? s.substring(0, 500) : s);
    }

    // ---------- the job card ----------

    static final class Card {
        final Map<String, String> job;
        final List<Map<String, String>> steps;
        /** One per "SSF1 labor" line: a day the bill withholds labor for workers not seen on site. */
        final List<Map<String, String>> labor;
        Card(Map<String, String> job, List<Map<String, String>> steps, List<Map<String, String>> labor) { this.job = job; this.steps = steps; this.labor = labor; }
        String item() { return job.getOrDefault("item", ""); }
        String place() { return job.getOrDefault("unit", "") + ", " + job.getOrDefault("room", ""); }
        int next() { return intOf(job.get("next")); }
        int total() { return intOf(job.get("total")); }
        boolean door() { return "yes".equals(job.get("door")); }
        boolean open() { return !"no".equals(job.get("open")); }
        Map<String, String> step(int seq) { for (Map<String, String> s : steps) if (intOf(s.get("step")) == seq) return s; return null; }
    }

    static int intOf(String s) { try { return Integer.parseInt(s == null ? "" : s.trim()); } catch (NumberFormatException e) { return 0; } }
    static Double dbl(String s) { try { return s == null ? null : Double.parseDouble(s.trim()); } catch (NumberFormatException e) { return null; } }

    /** Jira's wiki text may put a backslash before a character; the line is read without them. */
    static String unescape(String s) { return s.replaceAll("\\\\([^\\\\])", "$1"); }

    private static Map<String, String> kvs(String line) {
        Map<String, String> m = new LinkedHashMap<>();
        String[] parts = line.split(";\\s*");
        for (int i = 1; i < parts.length; i++) {
            int at = parts[i].indexOf(' ');
            if (at > 0) m.put(parts[i].substring(0, at), parts[i].substring(at + 1).trim());
        }
        return m;
    }

    /** The card from a request description, or null when the request has none (not a SmartSnagFix job). */
    static Card readCard(String description) {
        if (description == null) return null;
        Map<String, String> job = null;
        List<Map<String, String>> steps = new ArrayList<>(), labor = new ArrayList<>();
        for (String raw : description.split("\\r?\\n")) {
            String l = unescape(raw).trim();
            if (l.startsWith(SSF + " job;")) job = kvs(l);
            else if (l.startsWith(SSF + " card;")) steps.add(kvs(l));
            else if (l.startsWith(SSF + " labor;")) labor.add(kvs(l));
        }
        return job == null ? null : new Card(job, steps, labor);
    }

    /** "Membrane, 1.5, gal": {name, max, unit}; the name may hold commas, so the last two parts are the numbers. */
    static String[] material(String v) {
        if (v == null) return null;
        String[] p = v.split(",\\s*");
        if (p.length < 3) return null;
        StringBuilder name = new StringBuilder(p[0]);
        for (int i = 1; i < p.length - 2; i++) name.append(", ").append(p[i]);
        return new String[]{name.toString(), p[p.length - 2], p[p.length - 1]};
    }

    /** "Membrane area, sq ft": {name, unit}. */
    static String[] quantity(String v) {
        if (v == null) return null;
        int at = v.lastIndexOf(',');
        return at < 0 ? null : new String[]{v.substring(0, at).trim(), v.substring(at + 1).trim()};
    }

    /** "psi drop, max, 1.5": {unit, max|min, value}. */
    static String[] reading(String v) {
        if (v == null) return null;
        String[] p = v.split(",\\s*");
        return p.length == 3 ? p : null;
    }

    /** The parser's view of a card step. */
    static Spoken.Step spokenStep(Map<String, String> s) {
        String[] m = material(s.get("material"));
        String[] q = quantity(s.get("qty"));
        String crew = s.get("crew");
        return new Spoken.Step(crew == null ? null : intOf(crew), m == null ? null : m[0], m == null ? null : dbl(m[1]), m == null ? null : m[2], q == null ? null : q[0], q == null ? null : q[1]);
    }

    /** One word for a step's state on the job screen. */
    static String stateWord(String state) {
        if (state == null) return "Later";
        switch (state) {
            case "done": return "Done";
            case "waiting": return "Being checked";
            case "next": return "Next";
            case "redo": return "Take again";
            case "numbers": return "Fix the numbers";
            default: return "Later";
        }
    }

    /** "Due in 3 days", "Due today", "2 days overdue". Words, never a pill. */
    static String dueWords(String due, java.time.LocalDate today) {
        if (due == null || due.isEmpty()) return "";
        try {
            long d = java.time.temporal.ChronoUnit.DAYS.between(today, java.time.LocalDate.parse(due));
            if (d == 0) return "Due today";
            if (d > 0) return "Due in " + d + (d == 1 ? " day" : " days");
            return -d + (d == -1 ? " day overdue" : " days overdue");
        } catch (Exception e) { return ""; }
    }

    /** What the job list says under the place: the next step, or why there is none. */
    static String nextWords(Card c) {
        if (!c.open()) return "Done. The site team has signed it off.";
        int ask = videoAsk(c);
        if (ask > 0) return "Record the video of step " + ask + ".";
        int sent = videoSent(c);
        if (sent > 0) return "Wait for the site engineer to check step " + sent + ".";
        int n = c.next();
        if (n == 0) return c.total() == 0 ? "The plan is not approved yet." : "Nothing to record now. The site team checks it next.";
        Map<String, String> s = c.step(n);
        return "Next: step " + n + ", " + (s == null ? "" : s.getOrDefault("name", ""));
    }

    /** What the crew sees after Send. Sent, not saved: the server decides and answers on the request. */
    static String sentWords(int step, Map<String, String> s, boolean queued) {
        if (queued) return "Step " + step + " is kept on this phone. It sends when there is signal.";
        boolean critical = s != null && "yes".equals(s.get("witness"));
        return "Step " + step + " sent. " + (critical ? "Now record its video." : "The site team will check it.");
    }

    /** A claimed line against its allowance, one short sentence. */
    static String lineWords(String what, double value, String unit, Double max) {
        String v = Spoken.fmt(value) + (unit == null || unit.isEmpty() ? "" : " " + unit);
        if (max == null) return what + " on this step: " + v + ".";
        String allowance = Spoken.fmt(max) + (unit == null || unit.isEmpty() ? "" : " " + unit);
        return value > max + 1e-9 ? what + ": " + v + ", over the allowance of " + allowance + ", so an engineer checks it."
                : what + ": " + v + ", within the allowance of " + allowance + ".";
    }

    // ---------- the resident's status from the app's own comments ----------

    static final String[] LABELS = {"Already reported", "Not a defect", "Ready to sign", "Being fixed", "Reported", "Proven", "Open"};

    /** The status word of the latest SmartSnagFix status comment, or null. */
    static String statusOf(String comment) {
        if (comment == null) return null;
        for (String l : LABELS) if (comment.startsWith(l + ".")) return l;
        return null;
    }

    /** Proven and not answered yet: the phone asks "Is it fixed?". comments: oldest first, {body, mine}. */
    static boolean readyForOwner(List<String[]> comments) {
        String last = null;
        boolean answered = false;
        for (String[] c : comments) {
            String st = statusOf(c[0]);
            if (st != null && !"true".equals(c[1])) last = st;
            if (c[0] != null && (c[0].contains(SSF + " answer;") || c[0].startsWith("Thanks for telling us."))) answered = true;
        }
        return "Proven".equals(last) && !answered;
    }

    static String lower(String s) { return s == null ? "" : s.toLowerCase(Locale.US); }
}
