const { withGradleProperties } = require("@expo/config-plugins");

const SUPPORTED_ABIS = "arm64-v8a,x86_64";

module.exports = function withAndroidAbis(config) {
  return withGradleProperties(config, (gradleConfig) => {
    gradleConfig.modResults = gradleConfig.modResults.filter(
      (property) => property.key !== "reactNativeArchitectures",
    );
    gradleConfig.modResults.push({
      type: "property",
      key: "reactNativeArchitectures",
      value: SUPPORTED_ABIS,
    });
    return gradleConfig;
  });
};
