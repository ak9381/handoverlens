package com.handoverlens.capture;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.view.MotionEvent;
import android.widget.ImageView;

/** The photo; tap it to mark where the defect is. The mark is saved as a fraction of the width and height. */
final class PinImageView extends ImageView {
    double px = -1, py = -1;
    private final Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);

    PinImageView(Context c) {
        super(c);
        setAdjustViewBounds(true);
        setScaleType(ScaleType.FIT_CENTER);
        ring.setStyle(Paint.Style.STROKE);
        ring.setStrokeWidth(8f);
        ring.setColor(0xFFE34935);
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        if (e.getAction() == MotionEvent.ACTION_UP && getDrawable() != null) {
            px = Math.max(0, Math.min(1, e.getX() / getWidth()));
            py = Math.max(0, Math.min(1, e.getY() / getHeight()));
            setContentDescription("Defect marked on the photo");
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
        if (px >= 0) c.drawCircle((float) (px * getWidth()), (float) (py * getHeight()), 40f, ring);
    }
}
