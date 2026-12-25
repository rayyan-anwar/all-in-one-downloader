import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('android');
const appGradle = path.join(root, 'app', 'build.gradle');
const variablesGradle = path.join(root, 'variables.gradle');
const manifest = path.join(root, 'app', 'src', 'main', 'AndroidManifest.xml');
const mainActivity = path.join(root, 'app', 'src', 'main', 'java', 'com', 'rayyananwar', 'allinonedownloader', 'MainActivity.java');
const pluginTarget = path.join(root, 'app', 'src', 'main', 'java', 'com', 'rayyananwar', 'allinonedownloader', 'NativeDownloaderPlugin.java');

for (const file of [appGradle, variablesGradle, manifest, mainActivity]) {
  if (!fs.existsSync(file)) throw new Error('Expected generated Capacitor Android file is missing: ' + file);
}
let variables = fs.readFileSync(variablesGradle, 'utf8');
if (/minSdkVersion\\s*=\\s*23/.test(variables)) {
  variables = variables.replace(/minSdkVersion\\s*=\\s*23/, 'minSdkVersion = 24');
  fs.writeFileSync(variablesGradle, variables);
}
let gradle = fs.readFileSync(appGradle, 'utf8');
if (!gradle.includes('io.github.junkfood02.youtubedl-android:library:0.18.1')) {
  const match = gradle.match(/dependencies\s*\{/);
  if (!match) throw new Error('Could not find Android dependencies block.');
  const index = match.index + match[0].length;
  gradle = gradle.slice(0, index)
    + '\n    implementation "io.github.junkfood02.youtubedl-android:library:0.18.1"'
    + '\n    implementation "io.github.junkfood02.youtubedl-android:ffmpeg:0.18.1"\n'
    + gradle.slice(index);
  fs.writeFileSync(appGradle, gradle);
}
let xml = fs.readFileSync(manifest, 'utf8');
if (!xml.includes('android:extractNativeLibs=')) {
  xml = xml.replace('<application', '<application android:extractNativeLibs="true"');
  fs.writeFileSync(manifest, xml);
}
let activity = fs.readFileSync(mainActivity, 'utf8');
if (!activity.includes('NativeDownloaderPlugin.class')) {
  activity = activity.replace(
    'import com.getcapacitor.BridgeActivity;',
    'import android.os.Bundle;\nimport com.getcapacitor.BridgeActivity;'
  );
  activity = activity.replace(
    /public class MainActivity extends BridgeActivity\s*\{\s*\}/,
    'public class MainActivity extends BridgeActivity {\n'
      + '    @Override\n'
      + '    public void onCreate(Bundle savedInstanceState) {\n'
      + '        registerPlugin(NativeDownloaderPlugin.class);\n'
      + '        super.onCreate(savedInstanceState);\n'
      + '    }\n'
      + '}'
  );
  if (!activity.includes('NativeDownloaderPlugin.class')) {
    throw new Error('Could not register NativeDownloaderPlugin in MainActivity.');
  }
  fs.writeFileSync(mainActivity, activity);
}
fs.mkdirSync(path.dirname(pluginTarget), { recursive: true });
fs.copyFileSync(path.resolve('android-native/NativeDownloaderPlugin.java'), pluginTarget);
console.log('Installed the on-device yt-dlp + FFmpeg Capacitor plugin.');
