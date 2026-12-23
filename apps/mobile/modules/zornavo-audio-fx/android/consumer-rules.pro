# PlayerSessionLocator RNTP MusicModule -> musicService -> player -> exoPlayer zanjirini nom bo'yicha o'qiydi.
-keep class com.doublesymmetry.trackplayer.module.MusicModule { *; }
-keep class com.doublesymmetry.trackplayer.service.MusicService { *; }
-keep class com.doublesymmetry.kotlinaudio.players.** { *; }
-keepclassmembers class * implements com.google.android.exoplayer2.ExoPlayer { int getAudioSessionId(); }
