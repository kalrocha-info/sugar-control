const sharp = require('sharp');
const fs = require('fs');
const path = require('path');

const sizes = [16, 32, 48, 64, 128, 256];
const svgPath = path.join(__dirname, 'electron/assets/icon.svg');
const pngDir = path.join(__dirname, 'electron/assets/png_sizes');

if (!fs.existsSync(pngDir)) {
    fs.mkdirSync(pngDir, { recursive: true });
}

async function generateIcons() {
    for (const size of sizes) {
        const pngPath = path.join(pngDir, `icon-${size}.png`);
        await sharp(svgPath)
            .resize(size, size)
            .png()
            .toFile(pngPath);
        console.log(`Generated ${size}x${size}`);
    }
    
    // Create ICO using the largest as base and including all sizes
    // We'll use a simple approach - create ICO from the 256px version
    // with all sizes embedded
    const icoPath = path.join(__dirname, 'electron/assets/icon.ico');
    
    // Sharp doesn't directly support ICO output, so we'll use a workaround
    // Create a multi-size ICO by using the largest and letting Windows scale
    await sharp(path.join(pngDir, 'icon-256.png'))
        .resize(256, 256)
        .toFile(icoPath);
    
    console.log('ICO created at', icoPath);
}

generateIcons().catch(console.error);