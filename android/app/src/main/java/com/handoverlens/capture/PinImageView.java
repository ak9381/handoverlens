package com.handoverlens.capture;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.drawable.Drawable;
import android.view.MotionEvent;
import android.widget.ImageView;

/**
 * The photo; tap it (or drag the mark) to mark where the defect is. The mark is saved as a fraction of the photo's width and height,
 * mapped through the image matrix so it stays right however the photo is fitted into the view.
 */
final class PinImageView extends ImageView {
    double px = -1, py = -1;
    boolean pinnable = true;
    /** The number on the ring: 1 for a single capture, the row's number in a walk. */
    String label = "1";
    private final Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG), edge = new Paint(Paint.ANTI_ALIAS_FLAG), num = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final float dp;

    /** A numbered brick ring with a paper outline, so it reads on any photo and never by color alone. */
    PinImageView(Context c) {
        super(c);
        setScaleType(ScaleType.FIT_CENTER);
        dp = c.getResources().getDisplayMetrics().density;
        ring.setStyle(Paint.Style.STROKE);
        ring.setStrokeWidth(3 * dp);
        ring.setColor(MainActivity.REFUSED);
        edge.setStyle(Paint.Style.STROKE);
        edge.setStrokeWidth(7 * dp); // 2 dp of paper each side of the 3 dp ring
        edge.setColor(MainActivity.PAPER);
        num.setTextAlign(Paint.Align.CENTER);
        num.setTextSize(18 * dp);
        num.setFakeBoldText(true);
        num.setColor(MainActivity.REFUSED);
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        Drawable d = getDrawable();
        if (!pinnable || d == null) return false;
        // Tap to mark, or drag the mark; the screen reads it once the finger lifts.
        if (e.getAction() == MotionEvent.ACTION_DOWN) getParent().requestDisallowInterceptTouchEvent(true);
        if (e.getAction() == MotionEvent.ACTION_UP || e.getAction() == MotionEvent.ACTION_MOVE) {
            float[] p = {e.getX() - getPaddingLeft(), e.getY() - getPaddingTop()};
            Matrix inv = new Matrix();
            getImageMatrix().invert(inv);
            inv.mapPoints(p);
            px = Math.max(0, Math.min(1, p[0] / d.getIntrinsicWidth()));
            py = Math.max(0, Math.min(1, p[1] / d.getIntrinsicHeight()));
            setContentDescription("Photo with the defect marked. Tap again to move the mark.");
            invalidate();
            if (e.getAction() == MotionEvent.ACTION_UP) performClick();
        }
        return true;
    }

    @Override
    public boolean performClick() { return super.performClick(); }

    @Override
    protected void onDraw(Canvas c) {
        super.onDraw(c);
        Drawable d = getDrawable();
        if (px < 0 || d == null) return;
        float[] p = {(float) (px * d.getIntrinsicWidth()), (float) (py * d.getIntrinsicHeight())};
        getImageMatrix().mapPoints(p);
        float x = p[0] + getPaddingLeft(), y = p[1] + getPaddingTop(), r = 20 * dp;
        c.drawCircle(x, y, r, edge);
        c.drawCircle(x, y, r, ring);
        // The number on a paper disc inside the ring, as the web's pins.
        num.setStyle(Paint.Style.FILL);
        num.setColor(MainActivity.PAPER);
        c.drawCircle(x, y, 11 * dp, num);
        num.setColor(MainActivity.REFUSED);
        c.drawText(label, x, y - (num.descent() + num.ascent()) / 2, num);
    }
}
