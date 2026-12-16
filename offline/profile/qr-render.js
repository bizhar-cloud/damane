(() => {
  "use strict";
  // Maximum payload in byte mode with error correction Q, for QR versions 1 through 40.
  const byteCapacity = [
    11, 20, 32, 46, 60, 74, 86, 108, 130, 151, 177, 203, 241, 258, 292, 322, 364, 394, 442, 482, 509, 565, 611,
    661, 715, 751, 805, 868, 908, 982, 1030, 1112, 1168, 1228, 1283, 1351, 1423, 1499, 1579, 1663,
  ];
  function versionFor(ascii) {
    return byteCapacity.findIndex((limit) => ascii.length <= limit) + 1;
  }
  async function png(config, size) {
    // The fifth module leaves the required four clear even at antialiased finder edges.
    const modules = 17 + 4 * config.version;
    const margin = Math.ceil((size * 5) / (modules + 10));
    const generator = new QRCodeStyling({
      width: size,
      height: size,
      type: "canvas",
      margin,
      data: config.href,
      qrOptions: { typeNumber: config.version, mode: "Byte", errorCorrectionLevel: "Q" },
      dotsOptions: { type: config.shape, color: config.ink },
      cornersSquareOptions: { type: "square", color: config.ink },
      cornersDotOptions: { type: "square", color: config.ink },
      backgroundOptions: { color: config.paper },
    });
    const blob = await generator.getRawData("png");
    if (!blob || !blob.size) throw new Error("PNG encoding failed");
    return blob;
  }
  Bizhar.qr = { versionFor, png };
})();
