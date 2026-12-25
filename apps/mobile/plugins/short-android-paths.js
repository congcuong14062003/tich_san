const { withProjectBuildGradle } = require('expo/config-plugins');

const block = `
// Keep Windows CMake outputs within the Ninja path limit, including pnpm modules.
subprojects { module ->
  ["com.android.application", "com.android.library"].each { androidPlugin ->
    module.plugins.withId(androidPlugin) {
      module.androidComponents.finalizeDsl { android ->
        if (android.externalNativeBuild.cmake.path != null) {
          android.externalNativeBuild.cmake.buildStagingDirectory =
            rootProject.file(".cxx/" + module.name)
          android.defaultConfig.externalNativeBuild.cmake.arguments.add("-DCMAKE_OBJECT_PATH_MAX=230")
        }
      }
    }
  }
}
`;

module.exports = config => withProjectBuildGradle(config, config => {
  if (!config.modResults.contents.includes(block)) config.modResults.contents += block;
  return config;
});
