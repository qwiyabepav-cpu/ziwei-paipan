#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function parseArgs(argv) {
  let androidDir = path.join(rootDir, 'src-tauri', 'gen', 'android');
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--android-dir' && argv[i + 1]) {
      androidDir = path.resolve(argv[i + 1]);
      i += 1;
    }
  }
  return { androidDir };
}

function patchAndroidManifest(manifestPath) {
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`AndroidManifest.xml not found at ${manifestPath}`);
  }

  let xml = fs.readFileSync(manifestPath, 'utf8');

  const requiredPermissions = [
    'android.permission.INTERNET',
    'android.permission.ACCESS_NETWORK_STATE',
  ];

  for (const perm of requiredPermissions) {
    const escaped = perm.replace(/\./g, '\\.');
    const permRegex = new RegExp(`android:name=["']${escaped}["']`);
    if (!permRegex.test(xml)) {
      const tag = `    <uses-permission android:name="${perm}" />\n`;
      if (xml.includes('<application')) {
        xml = xml.replace('<application', `${tag}\n    <application`);
      } else {
        throw new Error('Could not locate <application> element in AndroidManifest.xml');
      }
    }
  }

  const appTagMatch = xml.match(/<application\b[\s\S]*?>/);
  if (!appTagMatch) {
    throw new Error('Could not parse <application ...> opening tag in AndroidManifest.xml');
  }

  const originalAppTag = appTagMatch[0];
  let updatedAppTag = originalAppTag;

  if (/android:networkSecurityConfig\s*=/.test(updatedAppTag)) {
    updatedAppTag = updatedAppTag.replace(
      /android:networkSecurityConfig\s*=\s*["'][^"']*["']/,
      'android:networkSecurityConfig="@xml/network_security_config"'
    );
  } else {
    updatedAppTag = updatedAppTag.replace(
      /^<application\b/,
      '<application\n        android:networkSecurityConfig="@xml/network_security_config"'
    );
  }

  if (updatedAppTag !== originalAppTag) {
    xml = xml.replace(originalAppTag, updatedAppTag);
  }

  fs.writeFileSync(manifestPath, xml, 'utf8');
}

function installNetworkSecurityConfig(androidDir) {
  const templatePath = path.join(
    rootDir,
    'src-tauri',
    'android-templates',
    'network_security_config.xml'
  );
  if (!fs.existsSync(templatePath)) {
    throw new Error(`network_security_config.xml template missing at ${templatePath}`);
  }

  const xmlDir = path.join(androidDir, 'app', 'src', 'main', 'res', 'xml');
  fs.mkdirSync(xmlDir, { recursive: true });
  const targetPath = path.join(xmlDir, 'network_security_config.xml');
  fs.copyFileSync(templatePath, targetPath);
}

const SIGNING_BEGIN = '// BEGIN ZIWEI_RELEASE_SIGNING';
const SIGNING_END = '// END ZIWEI_RELEASE_SIGNING';

const SIGNING_BLOCK = `${SIGNING_BEGIN}
android {
    val keystorePath = System.getenv("ZIWEI_KEYSTORE_PATH")
    val keystorePassword = System.getenv("ZIWEI_KEYSTORE_PASSWORD")
    val keyAliasName = System.getenv("ZIWEI_KEY_ALIAS")
    val keyPasswordValue = System.getenv("ZIWEI_KEY_PASSWORD")
    if (!keystorePath.isNullOrBlank() &&
        !keystorePassword.isNullOrBlank() &&
        !keyAliasName.isNullOrBlank() &&
        !keyPasswordValue.isNullOrBlank()
    ) {
        signingConfigs.maybeCreate("release").apply {
            storeFile = file(keystorePath)
            storePassword = keystorePassword
            keyAlias = keyAliasName
            keyPassword = keyPasswordValue
        }
        buildTypes.getByName("release") {
            signingConfig = signingConfigs.getByName("release")
        }
    }
}
${SIGNING_END}`;

function patchBuildGradle(gradlePath) {
  if (!fs.existsSync(gradlePath)) {
    throw new Error(`build.gradle.kts not found at ${gradlePath}`);
  }

  let content = fs.readFileSync(gradlePath, 'utf8');
  const existingBlockRegex = new RegExp(
    `\\n?${SIGNING_BEGIN}[\\s\\S]*?${SIGNING_END}\\n?`,
    'g'
  );
  content = content.replace(existingBlockRegex, '\n').trimEnd();
  content = `${content}\n\n${SIGNING_BLOCK}\n`;

  fs.writeFileSync(gradlePath, content, 'utf8');
}

function main() {
  const { androidDir } = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(androidDir)) {
    throw new Error(
      `Android project directory not found at ${androidDir}. Run "npx tauri android init" first.`
    );
  }

  const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
  const gradlePath = path.join(androidDir, 'app', 'build.gradle.kts');

  installNetworkSecurityConfig(androidDir);
  patchAndroidManifest(manifestPath);
  patchBuildGradle(gradlePath);

  console.log(`[patch-android] Patched Android project cleanly at ${androidDir}`);
}

try {
  main();
} catch (err) {
  console.error('[patch-android] Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
}
