/** External APK indexes. These open in the browser; Hydroid does not download or verify them. */
export function mirrorLinks(query: string) {
  const q = encodeURIComponent(query);
  return [
    { name: "APKMirror", url: `https://www.apkmirror.com/?post_type=app_release&searchblox=apk&s=${q}` },
    { name: "Uptodown", url: `https://en.uptodown.com/android/search?q=${q}` },
    { name: "APKPure", url: `https://apkpure.com/search?q=${q}` },
  ];
}
