# MediaPipe Tasks: the native code calls back into these Java classes by name over JNI, and its graph options are
# protobuf lite messages read by reflection, so R8 must neither rename nor remove them.
-keep class com.google.mediapipe.** { *; }
-keep class com.google.protobuf.** { *; }
-dontwarn com.google.mediapipe.**
-dontwarn com.google.protobuf.**
-dontwarn com.google.auto.value.**
-dontwarn javax.annotation.**
# MediaPipe logs through Flogger, which finds its caller by walking the stack for the logger's own class names;
# renamed, Graph's static init throws "no caller found on the stack" and the hand landmarker never starts.
-keep class com.google.common.flogger.** { *; }
-dontwarn com.google.common.flogger.**
