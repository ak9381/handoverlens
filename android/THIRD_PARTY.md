# Third-party code and models in the Capture app

| What | Version | Licence | Source |
|---|---|---|---|
| MediaPipe Tasks Vision (`com.google.mediapipe:tasks-vision`) and what it pulls in (`tasks-core`, Guava, Flogger, protobuf-javalite, AndroidX Annotation, Google datatransport) | 1.2.3 | Apache-2.0 (protobuf: BSD-3-Clause) | Google Maven, `https://dl.google.com/android/maven2/com/google/mediapipe/tasks-vision/1.2.3/` |
| Atkinson Hyperlegible Next and Mono, `app/src/main/res/font/atkinson_next.ttf`, `atkinson_mono.ttf` (latin, variable weight) | as in the web app | SIL OFL 1.1, text in `app/src/main/assets/licenses/OFL.txt` | The web app's `static/building/src/fonts/*.woff2`, unpacked to TrueType with no glyph changes |
| Hand landmarker model, `app/src/main/assets/hand_landmarker.task` | float16, version 1 | Apache-2.0 (MediaPipe hand landmarker model card) | `https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task` |

Model checks (7,819,105 bytes):

- MD5 as published by the bucket (`x-goog-hash`): `FTGEMOo4UWcP6ZFBFqnPrQ==` (matches)
- SHA-256: `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1`

The model is committed (under 10 MB, Apache-2.0), so the build needs no download beyond the Maven artifacts.

MediaPipe creates a usage logger on every start that would send stats to Google through datatransport. The classes
must be present or MediaPipe will not start, so `AndroidManifest.xml` removes the only backend (`cct`) that could send
anything. SelfCheck asserts that no backend is registered.
