package com.handoverlens.capture;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.drawable.Drawable;
import android.view.MotionEvent;
import android.widget.ImageView;

/**
 * The photo; tap it to mark where the defect is. The mark is saved as a fraction of the photo's width and height,
 * mapped through the image matrix so it stays right however the photo is fitted into the view.
 */
final class PinImageView extends ImageView {
    double px = -1, py = -1;
    boolean pinnable = true;
    private final Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);

    PinImageView(Context c) {
        super(c);
        setScaleType(ScaleType.FIT_CENTER);
        ring.setStyle(Paint.Style.STROKE);
        ring.setStrokeWidth(10f);
        ring.setColor(0xFFE34935);
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        Drawable d = getDrawable();
        if (!pinnable || d == null) return false;
        if (e.getAction() == MotionEvent.ACTION_UP) {
            float[] p = {e.getX() - getPaddingLeft(), e.getY() - getPaddingTop()};
            Matrix inv = new Matrix();
            getImageMatrix().invert(inv);
            inv.mapPoints(p);
            px = Math.max(0, Math.min(1, p[0] / d.getIntrinsicWidth()));
            py = Math.max(0, Math.min(1, p[1] / d.getIntrinsicHeight()));
            setContentDescription("Photo. Defect marked. Tap again to move the mark.");
            invalidate();
            performClick();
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
        c.drawCircle(p[0] + getPaddingLeft(), p[1] + getPaddingTop(), 44f, ring);
    }
}
