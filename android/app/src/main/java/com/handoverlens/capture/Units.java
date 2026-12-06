package com.handoverlens.capture;

import java.util.ArrayList;
import java.util.List;

/** DemoDev Skyline, Tower A: 20 floors, 4 units a floor (same layout as the Forge app's src/core/layout.ts). */
final class Units {
    static final String[] TRADES = {"plumbing", "electrical", "architectural", "structural", "mechanical"};
    static final String[] TRADE_LABELS = {"Plumbing", "Electrical", "Finishes", "Structure", "Mechanical"};
    private static final String[] BIG = {"Balcony", "Kitchen", "Living", "Bedroom 2", "Master bedroom", "Master bath", "Common bath"};
    private static final String[] SMALL = {"Balcony", "Kitchen", "Living", "Bath", "Bedroom 1", "Bedroom 2"};

    static List<String> all() {
        List<String> out = new ArrayList<>();
        for (int f = 1; f <= 20; f++) for (int s = 1; s <= 4; s++) out.add(String.format("A-%02d-%02d%02d", f, f, s));
        return out;
    }

    static String[] rooms(String unitId) {
        int suffix = Integer.parseInt(unitId.substring(unitId.length() - 2));
        return suffix == 1 || suffix == 4 ? BIG : SMALL;
    }
}
