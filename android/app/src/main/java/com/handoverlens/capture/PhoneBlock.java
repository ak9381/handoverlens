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

    static String field(String s) { return s == null ? "" : s.replaceAll("[;\\r\\n]+", ",").replaceAll("\\s+", " ").trim(); }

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

    private static String saidLine(String said) {
        if (said == null || said.trim().isEmpty()) return "";
        String s = said.replaceAll("\\s+", " ").trim();
        return "\nSaid: " + (s.length() > 500 ? s.substring(0, 500) : s);
    }

    // ---------- the job card ----------

    static final class Card {
        final Map<String, String> job;
        final List<Map<String, String>> steps;
        Card(Map<String, String> job, List<Map<String, String>> steps) { this.job = job; this.steps = steps; }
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
        List<Map<String, String>> steps = new ArrayList<>();
        for (String raw : description.split("\\r?\\n")) {
            String l = unescape(raw).trim();
            if (l.startsWith(SSF + " job;")) job = kvs(l);
            else if (l.startsWith(SSF + " card;")) steps.add(kvs(l));
        }
        return job == null ? null : new Card(job, steps);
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
        int n = c.next();
        if (n == 0) return c.total() == 0 ? "The plan is not approved yet." : "Nothing to record now. The site team checks it next.";
        Map<String, String> s = c.step(n);
        return "Next: step " + n + ", " + (s == null ? "" : s.getOrDefault("name", ""));
    }

    /** What the crew sees after Send. Sent, not saved: the server decides and answers on the request. */
    static String sentWords(int step, Map<String, String> s, boolean queued) {
        if (queued) return "Step " + step + " is kept on this phone. It sends when there is signal.";
        boolean witness = s != null && "yes".equals(s.get("witness"));
        return "Step " + step + " sent. " + (witness ? "The witness will check it." : "The site team will check it.");
    }

    /** A claimed line against its allowance, one short sentence. */
    static String lineWords(String what, double value, String unit, Double max) {
        String v = Spoken.fmt(value) + (unit == null || unit.isEmpty() ? "" : " " + unit);
        if (max == null) return what + ": " + v + ".";
        String allowance = Spoken.fmt(max) + (unit == null || unit.isEmpty() ? "" : " " + unit);
        return value > max + 1e-9 ? what + ": " + v + ". Over the allowance of " + allowance + ", so an engineer checks it."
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
