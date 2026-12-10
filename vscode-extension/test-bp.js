
const fs = require("fs");
const path = require("path");
const { buildBpV1 } = require("./out/bp-format.js");

const manifest = [
    "package_name=HolaMundo",
    "version=1.0.0",
    "description=Mi primer paquete Bacus",
    "target_os=linux",
    "target_arch=x86_64",
    "payload_format=raw-v1",
    "entrypoint=main.js",
    "file_count=1"
].join("\n") + "\n";

const entries = [
    {
        path: "main.js",
        type: "file",
        data: Buffer.from('console.log("Hola desde Bacus!");\n')
    }
];

try {
    const result = buildBpV1(manifest, entries);

    fs.writeFileSync(
        path.join(__dirname, "HolaMundo.bp"),
        result
    );

    console.log("¡Paquete BP creado correctamente!");
    console.log("Tamaño:", result.length, "bytes");
} catch (error) {
    console.error("Error:", error.message);
    process.exitCode = 1;
}
