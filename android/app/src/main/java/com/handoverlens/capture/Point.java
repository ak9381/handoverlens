package com.handoverlens.capture;

import java.util.List;

/**
 * Point and speak: which frame of the clip shows the problem, and where. A "point" is the index fingertip (hand
 * landmark 8) held steady, moving less than 3 percent of the frame, for at least 0.4 s. The longest such point wins;
 * its sharpest frame where the hand does not cover the spot becomes the photo, and the pin goes one finger segment
 * past the fingertip, along the finger (landmark 7 to 8). No platform code here, so SelfCheck can feed it made-up hands.
 */
final class Point {
    static final double STEADY = 0.03;
    static final long HOLD_MS = 400;
    static final int TIP = 8, DIP = 7, MAX_MS = 10_000;

    /** One sampled frame: its time, the hand's 21 landmarks as x0,y0,x1,y1... (0..1; null when no hand) and its sharpness. */
    static final class Sample {
        final long t;
        final float[] hand;
        final double sharp;
        Sample(long t, float[] hand, double sharp) { this.t = t; this.hand = hand; this.sharp = sharp; }
    }

    /** The chosen frame, and the pin on it (-1, -1 when no point was found, so the person taps). */
    static final class Choice {
        final int index;
        final double px, py;
        final boolean found;
        Choice(int index, double px, double py, boolean found) { this.index = index; this.px = px; this.py = py; this.found = found; }
    }

    /** The longest run of frames whose fingertip stays within STEADY of the run's first, held at least HOLD_MS; null if none. */
    static int[] steadyWindow(List<Sample> s) {
        int[] best = null;
        long bestMs = -1;
        for (int i = 0; i < s.size(); i++) {
            if (s.get(i).hand == null) continue;
            float x0 = s.get(i).hand[2 * TIP], y0 = s.get(i).hand[2 * TIP + 1];
            int j = i;
            while (j + 1 < s.size() && s.get(j + 1).hand != null
                    && Math.hypot(s.get(j + 1).hand[2 * TIP] - x0, s.get(j + 1).hand[2 * TIP + 1] - y0) < STEADY) j++;
            long ms = s.get(j).t - s.get(i).t;
            if (ms >= HOLD_MS && ms > bestMs) { best = new int[]{i, j}; bestMs = ms; }
        }
        return best;
    }

    /** One finger segment past the fingertip, along the finger; kept inside the frame. */
    static double[] pin(float[] hand) {
        double x = hand[2 * TIP] + (hand[2 * TIP] - hand[2 * DIP]), y = hand[2 * TIP + 1] + (hand[2 * TIP + 1] - hand[2 * DIP + 1]);
        return new double[]{clamp(x), clamp(y)};
    }

    /** The hand covers the spot when any landmark other than the fingertip's own two sits on it. */
    static boolean covers(float[] hand, double px, double py) {
        for (int k = 0; k < 21; k++) {
            if (k == TIP || k == DIP) continue;
            if (Math.hypot(hand[2 * k] - px, hand[2 * k + 1] - py) < STEADY) return true;
        }
        return false;
    }

    /** The point's frame and pin, or else the sharpest frame of the clip's middle third with no pin. */
    static Choice choose(List<Sample> s) {
        if (s.isEmpty()) return null;
        int[] w = steadyWindow(s);
        if (w != null) {
            int pick = -1, any = w[0];
            for (int i = w[0]; i <= w[1]; i++) {
                if (s.get(i).sharp > s.get(any).sharp) any = i;
                double[] p = pin(s.get(i).hand);
                if (!covers(s.get(i).hand, p[0], p[1]) && (pick < 0 || s.get(i).sharp > s.get(pick).sharp)) pick = i;
            }
            if (pick < 0) pick = any; // the hand covers the spot in every frame: still the sharpest of the point
            double[] p = pin(s.get(pick).hand);
            return new Choice(pick, p[0], p[1], true);
        }
        int from = s.size() / 3, to = Math.max(from, (2 * s.size()) / 3 - 1), pick = from;
        for (int i = from; i <= to && i < s.size(); i++) if (s.get(i).sharp > s.get(pick).sharp) pick = i;
        return new Choice(pick, -1, -1, false);
    }

    /** Sharpness: the variance of the 4-neighbour Laplacian over a grayscale frame (w by h, row by row). */
    static double sharpness(int[] gray, int w, int h) {
        double sum = 0, sq = 0;
        int n = 0;
        for (int y = 1; y < h - 1; y++)
            for (int x = 1; x < w - 1; x++) {
                int i = y * w + x;
                double l = gray[i - 1] + gray[i + 1] + gray[i - w] + gray[i + w] - 4.0 * gray[i];
                sum += l;
                sq += l * l;
                n++;
            }
        if (n == 0) return 0;
        double mean = sum / n;
        return sq / n - mean * mean;
    }

    private static double clamp(double v) { return Math.max(0, Math.min(1, v)); }
}
