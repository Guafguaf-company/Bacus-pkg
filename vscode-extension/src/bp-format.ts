
import { createHash } from "crypto";

export type BpInputEntry = {
    path: string;
    type: "file" | "directory";
    data?: Buffer;
};

const MAGIC = Buffer.from("BACUSBP1", "ascii");
const HEADER_SIZE = 44;
const FORMAT_VERSION = 0x00010000;

const REQUIRED_FIELDS = [
    "package_name",
    "version",
    "description",
    "target_os",
    "target_arch",
    "payload_format",
    "entrypoint",
    "file_count"
];

function fail(message: string): never {
    throw new Error(`BP 1.0: ${message}`);
}

function sha256(data: Buffer): Buffer {
    return createHash("sha256").update(data).digest();
}

function compareUtf8(a: string, b: string): number {
    return Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

function validatePath(value: string): void {
    if (!value || value.includes("\0")) {
        fail("La ruta está vacía o contiene NUL.");
    }

    if (value.startsWith("/") || value.endsWith("/")) {
        fail(`Ruta absoluta o terminada en '/': ${value}`);
    }

    if (value.includes("\\")) {
        fail(`No se permiten barras invertidas: ${value}`);
    }

    if (/^[A-Za-z]:/.test(value)) {
        fail(`No se permiten rutas de unidad: ${value}`);
    }

    const parts = value.split("/");

    for (const part of parts) {
        if (!part || part === "." || part === "..") {
            fail(`Componente de ruta no válido: ${value}`);
        }
    }

    if (Buffer.from(value, "utf8").toString("utf8") !== value) {
        fail(`Ruta UTF-8 no válida: ${value}`);
    }
}

function parseManifest(manifestText: string): Map<string, string> {
    if (!manifestText.endsWith("\n")) {
        fail("El manifiesto debe terminar con LF.");
    }

    if (manifestText.includes("\0")) {
        fail("El manifiesto contiene NUL.");
    }

    const fields = new Map<string, string>();
    const lines = manifestText.slice(0, -1).split("\n");

    for (const line of lines) {
        const separator = line.indexOf("=");

        if (separator <= 0) {
            fail(`Línea de manifiesto no válida: ${line}`);
        }

        const key = line.slice(0, separator);
        const value = line.slice(separator + 1);

        if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(key)) {
            fail(`Clave no válida: ${key}`);
        }

        if (fields.has(key)) {
            fail(`Clave duplicada: ${key}`);
        }

        if (/[\x00-\x1f\x7f]/.test(value)) {
            fail(`El campo ${key} contiene caracteres de control.`);
        }

        if (/%(?![0-9A-Fa-f]{2})/.test(value)) {
            fail(`Codificación porcentual inválida en ${key}.`);
        }

        fields.set(key, value);
    }

    for (const key of REQUIRED_FIELDS) {
        if (!fields.has(key)) {
            fail(`Falta el campo obligatorio: ${key}`);
        }
    }

    const packageName = fields.get("package_name")!;

    if (!/^[A-Za-z0-9._+-]+$/.test(packageName)) {
        fail("package_name contiene caracteres no permitidos.");
    }

    if (fields.get("payload_format") !== "raw-v1") {
        fail("payload_format debe ser raw-v1.");
    }

    const countText = fields.get("file_count")!;

    if (!/^(0|[1-9][0-9]*)$/.test(countText)) {
        fail("file_count debe ser un entero decimal.");
    }

    return fields;
}

export function buildBpV1(
    manifestText: string,
    input: BpInputEntry[]
): Buffer {
    const manifest = parseManifest(manifestText);

    if (Number(manifest.get("file_count")) !== input.length) {
        fail("file_count no coincide con la cantidad de entradas.");
    }

    const entries = [...input].map(entry => ({
        ...entry,
        data: entry.type === "file"
            ? Buffer.from(entry.data ?? Buffer.alloc(0))
            : Buffer.alloc(0)
    }));

    for (const entry of entries) {
        validatePath(entry.path);

        if (entry.type !== "file" && entry.type !== "directory") {
            fail(`Tipo de entrada no válido: ${entry.path}`);
        }

        if (entry.type === "directory" && entry.data.length !== 0) {
            fail(`Un directorio no puede contener datos: ${entry.path}`);
        }
    }

    entries.sort((a, b) => compareUtf8(a.path, b.path));

    for (let i = 1; i < entries.length; i++) {
        if (entries[i - 1].path === entries[i].path) {
            fail(`Ruta duplicada: ${entries[i].path}`);
        }
    }

    const normalized = new Set<string>();

    for (const entry of entries) {
        const key = entry.path.normalize("NFC");

        if (normalized.has(key)) {
            fail(`Colisión de rutas normalizadas: ${entry.path}`);
        }

        normalized.add(key);
    }

    const entrypoint = manifest.get("entrypoint")!;

    if (entrypoint !== "") {
        const target = entries.find(
            entry => entry.path === entrypoint && entry.type === "file"
        );

        if (!target) {
            fail("entrypoint debe apuntar a un archivo regular existente.");
        }
    }

    let payloadSize = 0n;

    const tableParts: Buffer[] = [];
    const payloadParts: Buffer[] = [];

    for (const entry of entries) {
        const pathBytes = Buffer.from(entry.path, "utf8");

        if (pathBytes.length > 0xffffffff) {
            fail(`Ruta demasiado larga: ${entry.path}`);
        }

        const fixed = Buffer.alloc(64);

        fixed.writeUInt32LE(pathBytes.length, 0);

        if (entry.type === "directory") {
            fixed.writeUInt8(1, 4);

            // Offset, tamaños y hash permanecen en cero.
        } else {
            const data = entry.data;
            const size = BigInt(data.length);

            fixed.writeUInt8(0, 4);
            fixed.writeBigUInt64LE(payloadSize, 8);
            fixed.writeBigUInt64LE(size, 16);
            fixed.writeBigUInt64LE(size, 24);
            sha256(data).copy(fixed, 32);

            payloadParts.push(data);
            payloadSize += size;
        }

        tableParts.push(fixed, pathBytes);
    }

    const manifestBuffer = Buffer.from(manifestText, "utf8");
    const tableBuffer = Buffer.concat(tableParts);
    const payloadBuffer = Buffer.concat(payloadParts);

    const header = Buffer.alloc(HEADER_SIZE);

    MAGIC.copy(header, 0);
    header.writeUInt32LE(HEADER_SIZE, 8);
    header.writeUInt32LE(FORMAT_VERSION, 12);
    header.writeUInt32LE(0, 16);
    header.writeBigUInt64LE(BigInt(manifestBuffer.length), 20);
    header.writeBigUInt64LE(BigInt(tableBuffer.length), 28);
    header.writeBigUInt64LE(payloadSize, 36);

    return Buffer.concat([
        header,
        manifestBuffer,
        tableBuffer,
        payloadBuffer
    ]);
}
