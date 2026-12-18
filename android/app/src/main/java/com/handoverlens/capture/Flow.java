package com.handoverlens.capture;

import java.util.ArrayList;
import java.util.List;

/**
 * One question per screen: the parts of the crew claim, the crew evidence, the resident report and the re-check, and
 * what each part needs before Next. Plain Java, so the unit tests cover it; the screens and the final send share it.
 */
final class Flow {
    private Flow() { }

    static final String PHOTO = "photo", NUMBERS = "numbers", DOOR = "door";

    /** The crew claim's parts in order: the photo, the numbers, the door code. The last part carries Record. */
    static List<String> claimParts(boolean photo, boolean numbers, boolean door) {
        List<String> p = new ArrayList<>();
        if (photo) p.add(PHOTO);
        if (numbers) p.add(NUMBERS);
        if (door) p.add(DOOR);
        if (p.isEmpty()) p.add(NUMBERS); // nothing to ask: one part with Record alone
        return p;
    }

    /** What the numbers part still needs, or null. The same words the send has always used. */
    static String claimNumbersGate(Spoken.Step sp, boolean work, Integer crew, Double material, Double qty) {
        if (sp.crewMax != null && crew == null) return "Say or set the crew on this step.";
        if (sp.matName != null && material == null) return "Say or set the " + sp.matName.toLowerCase(java.util.Locale.US) + " used, 0 if none.";
        if (sp.qtyName != null && work && qty == null) return "Say or set the " + sp.qtyName.toLowerCase(java.util.Locale.US) + ".";
        return null;
    }

    /** A door code is asked only on cards that carry one; asked and empty holds the send. */
    /** A critical step's video: the frames read from it, and what he did in at least a few words (said or typed). */
    static String videoGate(int frames, String said) {
        if (frames == 0) return "Record the video first.";
        return said == null || said.trim().length() < 3 ? "Say or type what you did." : null;
    }

    static String doorGate(String code) { return code != null && code.isEmpty() ? "Enter the door code from this unit's door." : null; }

    /** Show who worked: 0 crew photos, 1 names, 2 sign-in sheet (optional), 3 note (optional) and Send. */
    static final int EVIDENCE_PARTS = 4;

    static String evidenceGate(int part, int crewPhotos, String names) {
        if (part >= 0 && crewPhotos == 0) return "Add at least one photo of the crew at work that day.";
        if (part >= 1 && PhoneBlock.names(names).isEmpty()) return "Name the workers who were on site that day.";
        return null;
    }

    /** The resident report: 0 the room, 1 the words, 2 whether it is dangerous, then Send. */
    static String reportGate(int part, String room, String said, Boolean danger) {
        if (part >= 0 && room == null) return "Pick the room.";
        if (part >= 1 && (said == null || said.trim().length() < 5)) return "Say or type what is wrong, in a few words.";
        if (part >= 2 && danger == null) return "Answer the question: is it dangerous right now?";
        return null;
    }

    /** The re-check: the words first; Not fixed then asks whether it is dangerous. */
    static String recheckGate(boolean notFixed, boolean dangerPart, String words, Boolean hazard) {
        if (words == null || words.trim().length() < 5) return notFixed ? "Say or type what is still wrong, in a few words." : "Say or type what you checked, in a few words.";
        if (notFixed && dangerPart && hazard == null) return "Answer the question: is it dangerous right now?";
        return null;
    }
}
