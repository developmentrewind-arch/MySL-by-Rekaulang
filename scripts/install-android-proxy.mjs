import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const root = process.cwd();
const config = JSON.parse(readFileSync(resolve(root, 'capacitor.config.json'), 'utf8'));
const packagePath = config.appId.replaceAll('.', '/');
const javaDir = resolve(root, 'android/app/src/main/java', packagePath);
const mainActivity = resolve(javaDir, 'MainActivity.java');
const pluginTarget = resolve(javaDir, 'ProxyHttpPlugin.java');
const pluginSource = resolve(root, 'native/android/ProxyHttpPlugin.java');
const appGradle = resolve(root, 'android/app/build.gradle');

mkdirSync(dirname(pluginTarget), { recursive: true });
copyFileSync(pluginSource, pluginTarget);

let source = readFileSync(mainActivity, 'utf8');
if (!source.includes('registerPlugin(ProxyHttpPlugin.class)')) {
  const emptyActivity = /public class MainActivity extends BridgeActivity\s*\{\s*\}/;
  if (!emptyActivity.test(source)) {
    throw new Error(`Unexpected generated MainActivity format: ${mainActivity}`);
  }
  source = source.replace(
    emptyActivity,
    `public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(ProxyHttpPlugin.class);
        super.onCreate(savedInstanceState);
    }
}`
  );
  writeFileSync(mainActivity, source);
}

let gradle = readFileSync(appGradle, 'utf8');
if (!gradle.includes('androidx.webkit:webkit:')) {
  const dependencies = /dependencies\s*\{/;
  if (!dependencies.test(gradle)) {
    throw new Error(`Could not find dependencies block in ${appGradle}`);
  }
  gradle = gradle.replace(
    dependencies,
    '$&\n    implementation "androidx.webkit:webkit:1.9.0"'
  );
  writeFileSync(appGradle, gradle);
}
