package com.handoverlens.capture;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * "Say materials and labor": the crew's words read into numbers for ONE step, by fixed rules (no AI). The same rules
 * as src/core/spoken.ts, on the same cases (debug assets spoken-cases.json); docs/contractor-phone-contract.md, section 5.
 * Only the step's own material and quantity count; any other amount is shown and never sent as a claim.
 */
final class Spoken {
    /** What the step allows, from its job card line. null fields: the step does not ask for it. */
    static final class Step {
        final Integer crewMax;
        final String matName, matUnit, qtyName, qtyUnit;
        final Double matMax;
        Step(Integer crewMax, String matName, Double matMax, String matUnit, String qtyName, String qtyUnit) {
            this.crewMax = crewMax; this.matName = matName; this.matMax = matMax; this.matUnit = matUnit; this.qtyName = qtyName; this.qtyUnit = qtyUnit;
        }
    }

    static final class Result {
        Integer crew;
        Double hours, materialQty, qty;
        /** "2 l" when the material was said in another unit and converted. */
        String materialFrom;
        final List<String[]> others = new ArrayList<>(); // {value, unit}
    }

    private static final Map<String, Integer> SMALL = new HashMap<>(), TENS = new HashMap<>();
    private static final String[][] UNIT_WORDS = {
        {"square feet", "sq ft"}, {"square foot", "sq ft"}, {"sq ft", "sq ft"}, {"sqft", "sq ft"}, {"square meters", "sq m"}, {"square meter", "sq m"},
        {"square metres", "sq m"}, {"square metre", "sq m"}, {"sq m", "sq m"}, {"linear feet", "ft"}, {"linear foot", "ft"}, {"running feet", "ft"},
        {"gallons", "gal"}, {"gallon", "gal"}, {"gal", "gal"}, {"gals", "gal"}, {"quarts", "qt"}, {"quart", "qt"}, {"liters", "l"}, {"liter", "l"},
        {"litres", "l"}, {"litre", "l"}, {"l", "l"}, {"milliliters", "ml"}, {"milliliter", "ml"}, {"ml", "ml"}, {"feet", "ft"}, {"foot", "ft"}, {"ft", "ft"},
        {"meters", "m"}, {"meter", "m"}, {"metres", "m"}, {"metre", "m"}, {"inches", "in"}, {"inch", "in"}, {"pounds", "lb"}, {"pound", "lb"},
        {"lbs", "lb"}, {"lb", "lb"}, {"kilograms", "kg"}, {"kilogram", "kg"}, {"kilos", "kg"}, {"kilo", "kg"}, {"kg", "kg"}, {"ounces", "oz"}, {"ounce", "oz"},
        {"oz", "oz"}, {"rolls", "roll"}, {"roll", "roll"}, {"buckets", "bucket"}, {"bucket", "bucket"}, {"pails", "pail"}, {"pail", "pail"},
        {"bags", "bag"}, {"bag", "bag"}, {"boxes", "box"}, {"box", "box"}, {"tubes", "tube"}, {"tube", "tube"}, {"cartridges", "tube"}, {"cartridge", "tube"},
        {"sheets", "sheet"}, {"sheet", "sheet"}, {"pieces", "pc"}, {"piece", "pc"}, {"pcs", "pc"}, {"cans", "can"}, {"can", "can"}, {"tiles", "tile"}, {"tile", "tile"},
    };
    private static final Map<String, Map<String, Double>> TO = new HashMap<>();
    private static final Set<String> CREW_WORDS = new HashSet<>(java.util.Arrays.asList("men", "man", "guys", "guy", "people", "person", "persons", "workers", "worker", "crew",
            "laborers", "laborer", "labourers", "labourer", "helpers", "helper", "hands", "painters", "plumbers", "electricians", "techs", "tilers", "installers", "others"));
    private static final Set<String> HOUR_WORDS = new HashSet<>(java.util.Arrays.asList("hours", "hour", "hrs", "hr"));
    private static final Set<String> FILLER = new HashSet<>(java.util.Arrays.asList("of", "a", "an", "the"));

    static {
        String[] small = {"zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"};
        for (int i = 0; i < small.length; i++) SMALL.put(small[i], i);
        SMALL.put("dozen", 12);
        String[] tens = {"twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"};
        for (int i = 0; i < tens.length; i++) TENS.put(tens[i], 20 + 10 * i);
        to("gal", "l", 3.78541); to("gal", "qt", 4); to("l", "gal", 1 / 3.78541); to("l", "ml", 1000); to("qt", "gal", 0.25); to("ml", "l", 0.001);
        to("sq ft", "sq m", 1 / 10.7639); to("sq m", "sq ft", 10.7639); to("ft", "m", 0.3048); to("ft", "in", 12); to("m", "ft", 3.28084); to("in", "ft", 1.0 / 12);
        to("lb", "kg", 0.453592); to("lb", "oz", 16); to("kg", "lb", 2.20462); to("oz", "lb", 1.0 / 16);
    }
    private static void to(String a, String b, double f) { TO.computeIfAbsent(a, k -> new HashMap<>()).put(b, f); }

    private Spoken() { }

    static double round2(double n) { return Math.round(n * 100) / 100.0; }

    /** The canonical form of a step's unit as the procedure writes it ("Gallons", "sq. ft", "Rolls"). */
    static String canonUnit(String u) {
        String w = u.toLowerCase(Locale.US).replace(".", "").replaceAll("\\s+", " ").trim();
        for (String[] p : UNIT_WORDS) if (p[0].equals(w)) return p[1];
        return w.replaceAll("s$", "");
    }

    static List<String> tokens(String text) {
        String s = (text == null ? "" : text).toLowerCase(Locale.US)
                .replaceAll("(\\d),(\\d{3})", "$1$2")
                .replaceAll("(\\d)\\s*(sq)\\b", "$1 $2")
                .replaceAll("(\\d)([a-z])", "$1 $2")
                .replaceAll("[^a-z0-9./\\s]", " ")
                .replaceAll("\\.(?!\\d)", " ");
        List<String> out = new ArrayList<>();
        for (String w : s.split("\\s+")) if (!w.isEmpty()) out.add(w);
        return out;
    }

    private static String at(List<String> t, int i) { return i >= 0 && i < t.size() ? t.get(i) : null; }
    private static boolean is(List<String> t, int i, String w) { return w.equals(at(t, i)); }
    private static boolean isInt(double v) { return v == Math.rint(v); }

    /** {value, next} or null. */
    static double[] numberAt(List<String> t, int i) {
        String w = at(t, i);
        if (w == null) return null;
        Double value = null;
        int next = i + 1;
        if (w.matches("\\d+(\\.\\d+)?")) value = Double.parseDouble(w);
        else if (w.matches("\\d+/\\d+")) { String[] p = w.split("/"); double b = Double.parseDouble(p[1]); value = b == 0 ? null : Double.parseDouble(p[0]) / b; }
        else if (w.equals("half")) value = 0.5;
        else if ((w.equals("a") || w.equals("an")) && is(t, i + 1, "half")) { value = 0.5; next = i + 2; }
        else if ((w.equals("a") || w.equals("one")) && is(t, i + 1, "quarter")) { value = 0.25; next = i + 2; }
        else if (w.equals("a") && is(t, i + 1, "couple")) { value = 2.0; next = is(t, i + 2, "of") ? i + 3 : i + 2; }
        else if (w.equals("a") && is(t, i + 1, "dozen")) { value = 12.0; next = i + 2; }
        else if (TENS.containsKey(w)) {
            value = (double) TENS.get(w);
            Integer u = SMALL.get(at(t, i + 1));
            if (u != null && u > 0 && u < 10) { value += u; next = i + 2; }
        } else if (SMALL.containsKey(w)) value = (double) SMALL.get(w);
        else if (w.equals("a") || w.equals("an") || w.equals("another")) value = 1.0;
        if (value == null) return null;
        if (is(t, next, "hundred") && value < 100) { value *= 100; next++; }
        if ((is(t, next, "quarter") || is(t, next, "quarters")) && value >= 1 && value <= 3 && !Character.isDigit(w.charAt(0))) { value = value / 4; next++; }
        if (is(t, next, "point") && at(t, next + 1) != null) {
            String n1 = at(t, next + 1);
            String d = n1.matches("\\d+") ? n1 : SMALL.containsKey(n1) && SMALL.get(n1) < 10 ? String.valueOf(SMALL.get(n1)) : null;
            if (d != null) { value = Double.parseDouble((long) Math.floor(value) + "." + d); next += 2; }
        }
        if (is(t, next, "and") && is(t, next + 1, "a") && (is(t, next + 2, "half") || is(t, next + 2, "quarter"))) { value += is(t, next + 2, "half") ? 0.5 : 0.25; next += 3; }
        return new double[]{value, next};
    }

    /** {unit, next} or null; two-word units first. */
    private static Object[] unitAt(List<String> t, int i) {
        String a = at(t, i), b = at(t, i + 1);
        if (a == null) return null;
        if (b != null) for (String[] p : UNIT_WORDS) if (p[0].equals(a + " " + b)) return new Object[]{p[1], i + 2};
        for (String[] p : UNIT_WORDS) if (p[0].equals(a)) return new Object[]{p[1], i + 1};
        return null;
    }

    private static Double convert(double v, String from, String to) {
        if (from.equals(to)) return v;
        Map<String, Double> m = TO.get(from);
        Double f = m == null ? null : m.get(to);
        return f == null ? null : v * f;
    }

    static Result parse(String text, Step step) {
        List<String> t = tokens(text);
        Result out = new Result();
        String matUnit = step.matUnit != null ? canonUnit(step.matUnit) : null;
        String qtyUnit = step.qtyUnit != null ? canonUnit(step.qtyUnit) : null;
        Double material = null, qty = null;
        String from = null;
        int i = 0;
        while (i < t.size()) {
            String w = t.get(i);
            if ((w.equals("just") || w.equals("only")) && (is(t, i + 1, "me") || is(t, i + 1, "myself"))) { out.crew = 1; i += 2; continue; }
            if (w.equals("by") && is(t, i + 1, "myself")) { out.crew = 1; i += 2; continue; }
            if (w.equals("me") && is(t, i + 1, "and")) {
                double[] n = numberAt(t, i + 2);
                if (n != null && isInt(n[0]) && at(t, (int) n[1]) != null && CREW_WORDS.contains(at(t, (int) n[1]))) { out.crew = (int) n[0] + 1; i = (int) n[1] + 1; continue; }
            }
            if (w.equals("crew") && (is(t, i + 1, "of") || numberAt(t, i + 1) != null)) {
                double[] n = numberAt(t, is(t, i + 1, "of") ? i + 2 : i + 1);
                if (n != null && isInt(n[0]) && n[0] > 0) { out.crew = (int) n[0]; i = (int) n[1]; continue; }
            }
            if (w.equals("all") && is(t, i + 1, "day")) { out.hours = round2((out.hours == null ? 0 : out.hours) + 8); i += 2; continue; }
            if ((w.equals("full") || w.equals("whole")) && is(t, i + 1, "day")) { out.hours = round2((out.hours == null ? 0 : out.hours) + 8); i += 2; continue; }
            if (w.equals("half") && (is(t, i + 1, "a") || is(t, i + 1, "the")) && is(t, i + 2, "day")) { out.hours = round2((out.hours == null ? 0 : out.hours) + 4); i += 3; continue; }
            double[] n = numberAt(t, i);
            if (n == null) { i++; continue; }
            double v0 = n[0];
            int j = (int) n[1];
            while (at(t, j) != null && FILLER.contains(at(t, j)) && unitAt(t, j) == null && !(is(t, j, "of") && is(t, j + 1, "us"))) j++;
            if (is(t, j, "of") && is(t, j + 1, "us") && isInt(v0)) { out.crew = (int) v0; i = j + 2; continue; }
            if (is(t, j, "man") && is(t, j + 1, "crew") && isInt(v0)) { out.crew = (int) v0; i = j + 2; continue; }
            boolean crewOfN = is(t, j, "crew") && (is(t, j + 1, "of") || (at(t, j + 1) != null && Character.isDigit(at(t, j + 1).charAt(0))));
            if (at(t, j) != null && CREW_WORDS.contains(at(t, j)) && !crewOfN && isInt(v0) && v0 > 0) { out.crew = (int) v0; i = j + 1; continue; }
            if (at(t, j) != null && HOUR_WORDS.contains(at(t, j))) {
                double h = v0;
                j++;
                if (is(t, j, "and") && is(t, j + 1, "a") && is(t, j + 2, "half")) { h += 0.5; j += 3; }
                out.hours = round2((out.hours == null ? 0 : out.hours) + h);
                i = j;
                continue;
            }
            if (is(t, j, "minutes") || is(t, j, "minute") || is(t, j, "mins") || is(t, j, "min")) { out.hours = round2((out.hours == null ? 0 : out.hours) + v0 / 60); i = j + 1; continue; }
            Object[] u = unitAt(t, j);
            if (u == null) { i = (int) n[1] > i ? (int) n[1] : i + 1; continue; }
            String unit = (String) u[0];
            double value = v0;
            j = (Integer) u[1];
            if (is(t, j, "and") && is(t, j + 1, "a") && (is(t, j + 2, "half") || is(t, j + 2, "quarter"))) { value += is(t, j + 2, "half") ? 0.5 : 0.25; j += 3; }
            i = j;
            if (qtyUnit != null && unit.equals(qtyUnit) && !unit.equals(matUnit)) { qty = round2((qty == null ? 0 : qty) + value); continue; }
            Double asMat = matUnit != null ? convert(value, unit, matUnit) : null;
            if (asMat != null) {
                material = (material == null ? 0 : material) + asMat;
                if (!unit.equals(matUnit)) from = fmt(round2(value)) + " " + unit;
                continue;
            }
            Double asQty = qtyUnit != null ? convert(value, unit, qtyUnit) : null;
            if (asQty != null) { qty = round2((qty == null ? 0 : qty) + asQty); continue; }
            out.others.add(new String[]{fmt(round2(value)), unit});
        }
        if (material != null && step.matName != null) { out.materialQty = round2(material); out.materialFrom = from; }
        if (qty != null && step.qtyName != null) out.qty = qty;
        return out;
    }

    /** 2 not 2.0; 1.5 stays 1.5. */
    static String fmt(double v) { return v == Math.rint(v) ? String.valueOf((long) v) : String.valueOf(round2(v)); }
}
