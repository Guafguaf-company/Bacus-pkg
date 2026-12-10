"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.activate = activate;
exports.deactivate = deactivate;
const vscode = __importStar(require("vscode"));
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const bp_format_1 = require("./bp-format");
const LANGUAGES = [
    { label: "Python", value: "python", file: "main.py", content: 'print("Hola desde Bacus!")\n' },
    { label: "C", value: "c", file: "main.c", content: '#include <stdio.h>\n\nint main(void) {\n    printf("Hola desde Bacus!\\n");\n    return 0;\n}\n' },
    { label: "C++", value: "cpp", file: "main.cpp", content: '#include <iostream>\n\nint main() {\n    std::cout << "Hola desde Bacus!" << std::endl;\n    return 0;\n}\n' },
    { label: "JavaScript", value: "javascript", file: "main.js", content: 'console.log("Hola desde Bacus!");\n' },
    { label: "TypeScript", value: "typescript", file: "main.ts", content: 'console.log("Hola desde Bacus!");\n' },
    { label: "HTML", value: "html", file: "index.html", content: '<!doctype html>\n<html lang="es">\n<head>\n<meta charset="UTF-8">\n<title>Hola Bacus</title>\n</head>\n<body>\n<h1>Hola desde Bacus!</h1>\n</body>\n</html>\n' },
    { label: "Shell", value: "shell", file: "main.sh", content: '#!/bin/sh\necho "Hola desde Bacus!"\n' },
    { label: "Sin lenguaje", value: "none", file: "", content: "" }
];
function packageRoot() {
    const folder = vscode.workspace.workspaceFolders?.[0];
    return folder?.uri.fsPath;
}
function manifestValue(value) {
    return value.replace(/[%=\r\n]/g, character => {
        return "%" + character.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0");
    });
}
function readManifest(manifestPath) {
    const content = fs.readFileSync(manifestPath, "utf8");
    if (!content.endsWith("\n")) {
        throw new Error("manifest.bp debe terminar con LF.");
    }
    const fields = new Map();
    for (const line of content.slice(0, -1).split("\n")) {
        const separator = line.indexOf("=");
        if (separator <= 0) {
            throw new Error(`Línea inválida: ${line}`);
        }
        const key = line.slice(0, separator);
        const value = line.slice(separator + 1);
        if (fields.has(key)) {
            throw new Error(`Campo duplicado: ${key}`);
        }
        fields.set(key, value);
    }
    return fields;
}
function collectFiles(directory) {
    const result = [];
    function walk(current) {
        const items = fs.readdirSync(current, { withFileTypes: true });
        for (const item of items) {
            if (item.isSymbolicLink()) {
                throw new Error(`No se admiten enlaces simbólicos: ${item.name}`);
            }
            const absolute = path.join(current, item.name);
            const relative = path.relative(directory, absolute).split(path.sep).join("/");
            if (item.isDirectory()) {
                result.push({
                    path: relative,
                    type: "directory"
                });
                walk(absolute);
            }
            else if (item.isFile()) {
                result.push({
                    path: relative,
                    type: "file",
                    data: fs.readFileSync(absolute)
                });
            }
        }
    }
    walk(directory);
    return result;
}
function loadPackage(root) {
    const manifestPath = path.join(root, "Contents", "manifest.bp");
    if (!fs.existsSync(manifestPath)) {
        throw new Error("No se encontró Contents/manifest.bp.");
    }
    const manifestText = fs.readFileSync(manifestPath, "utf8");
    const config = readManifest(manifestPath);
    const entries = collectFiles(path.join(root, "Contents"));
    const manifestEntry = entries.find(entry => entry.path === "manifest.bp");
    if (!manifestEntry) {
        throw new Error("No se encontró manifest.bp.");
    }
    const payloadEntries = entries.filter(entry => entry.path !== "manifest.bp");
    const finalManifest = new Map(config);
    finalManifest.set("file_count", String(payloadEntries.length));
    const finalText = Array.from(finalManifest.entries())
        .map(([key, value]) => `${key}=${value}`)
        .join("\n") + "\n";
    return {
        config: finalManifest,
        entries: payloadEntries,
        manifestText: finalText
    };
}
async function createPackageProject() {
    const name = await vscode.window.showInputBox({
        title: "Bacus Studio — Nuevo paquete",
        prompt: "Nombre del paquete",
        value: "HolaMundo",
        validateInput: value => /^[A-Za-z0-9._+-]+$/.test(value)
            ? undefined
            : "Usá letras, números, punto, guion o guion bajo."
    });
    if (!name)
        return;
    const version = await vscode.window.showInputBox({
        title: "Información del paquete",
        prompt: "Versión",
        value: "1.0.0"
    });
    if (!version)
        return;
    const description = await vscode.window.showInputBox({
        title: "Información del paquete",
        prompt: "Descripción",
        value: "Mi primer paquete Bacus"
    });
    if (description === undefined)
        return;
    const targetOS = await vscode.window.showQuickPick(["linux", "windows", "macos", "freebsd", "kolibrios", "any"], { title: "Sistema operativo de destino" });
    if (!targetOS)
        return;
    const targetArch = await vscode.window.showQuickPick(["x86", "x86_64", "arm", "aarch64", "riscv64", "any"], { title: "Arquitectura de destino" });
    if (!targetArch)
        return;
    const language = await vscode.window.showQuickPick(LANGUAGES.map(item => ({
        label: item.label,
        description: item.value,
        detail: item.file || "Paquete sin archivo inicial"
    })), { title: "Elegí el lenguaje inicial" });
    if (!language)
        return;
    const selected = LANGUAGES.find(item => item.value === language.description);
    const workspace = packageRoot();
    const parent = workspace
        ? workspace
        : await vscode.window.showOpenDialog({
            canSelectFiles: false,
            canSelectFolders: true,
            canSelectMany: false,
            openLabel: "Elegir ubicación"
        }).then(result => result?.[0].fsPath);
    if (!parent)
        return;
    const root = path.join(parent, `${name}.bp`);
    const contents = path.join(root, "Contents");
    if (fs.existsSync(root)) {
        vscode.window.showErrorMessage("Ya existe una carpeta con ese nombre.");
        return;
    }
    fs.mkdirSync(path.join(contents, "bin", `${targetOS}-${targetArch}`), { recursive: true });
    fs.mkdirSync(path.join(contents, "resources"), { recursive: true });
    fs.mkdirSync(path.join(contents, "libraries"), { recursive: true });
    fs.mkdirSync(path.join(contents, "data"), { recursive: true });
    if (selected.file) {
        fs.writeFileSync(path.join(contents, selected.file), selected.content, "utf8");
    }
    const entrypoint = selected.file;
    const manifest = [
        `package_name=${name}`,
        `version=${manifestValue(version)}`,
        `description=${manifestValue(description)}`,
        `target_os=${targetOS}`,
        `target_arch=${targetArch}`,
        "payload_format=raw-v1",
        `entrypoint=${manifestValue(entrypoint)}`,
        "file_count=0"
    ].join("\n") + "\n";
    fs.writeFileSync(path.join(contents, "manifest.bp"), manifest, "utf8");
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(contents, "manifest.bp")));
    await vscode.window.showTextDocument(document);
    vscode.window.showInformationMessage(`Proyecto ${name}.bp creado correctamente.`);
}
async function validatePackage() {
    const root = packageRoot();
    if (!root) {
        vscode.window.showErrorMessage("Abrí una carpeta de proyecto primero.");
        return;
    }
    try {
        const project = loadPackage(root);
        (0, bp_format_1.buildBpV1)(project.manifestText, project.entries);
        vscode.window.showInformationMessage(`Paquete válido: ${project.config.get("package_name")}`);
    }
    catch (error) {
        vscode.window.showErrorMessage(`Error de validación: ${String(error)}`);
    }
}
async function buildPackage() {
    const root = packageRoot();
    if (!root) {
        vscode.window.showErrorMessage("Abrí una carpeta de proyecto primero.");
        return;
    }
    try {
        const project = loadPackage(root);
        const binary = (0, bp_format_1.buildBpV1)(project.manifestText, project.entries);
        const output = await vscode.window.showSaveDialog({
            defaultUri: vscode.Uri.file(path.join(path.dirname(root), `${project.config.get("package_name")}.bp`)),
            filters: {
                "Paquetes Bacus": ["bp"]
            },
            saveLabel: "Construir paquete"
        });
        if (!output)
            return;
        fs.writeFileSync(output.fsPath, binary);
        vscode.window.showInformationMessage(`Paquete construido: ${output.fsPath}`);
    }
    catch (error) {
        vscode.window.showErrorMessage(`No se pudo construir: ${String(error)}`);
    }
}
async function inspectPackage() {
    const selected = await vscode.window.showOpenDialog({
        canSelectFiles: true,
        canSelectFolders: false,
        canSelectMany: false,
        filters: {
            "Paquetes Bacus": ["bp"]
        },
        openLabel: "Inspeccionar paquete"
    });
    if (!selected?.[0])
        return;
    try {
        const data = fs.readFileSync(selected[0].fsPath);
        if (data.length < 44 || data.subarray(0, 8).toString("ascii") !== "BACUSBP1") {
            throw new Error("No es un paquete BP 1.0 válido.");
        }
        const headerSize = data.readUInt32LE(8);
        const version = data.readUInt32LE(12);
        const flags = data.readUInt32LE(16);
        const manifestSize = data.readBigUInt64LE(20);
        const tableSize = data.readBigUInt64LE(28);
        const payloadSize = data.readBigUInt64LE(36);
        if (headerSize !== 44 || version !== 0x00010000 || flags !== 0) {
            throw new Error("Cabecera BP no compatible.");
        }
        const total = 44n + manifestSize + tableSize + payloadSize;
        if (total !== BigInt(data.length)) {
            throw new Error("Los tamaños de la cabecera no coinciden con el archivo.");
        }
        if (manifestSize > BigInt(Number.MAX_SAFE_INTEGER)) {
            throw new Error("Manifiesto demasiado grande para inspeccionar.");
        }
        const manifest = data
            .subarray(44, 44 + Number(manifestSize))
            .toString("utf8");
        const panel = vscode.window.createOutputChannel("Bacus Studio");
        panel.clear();
        panel.appendLine("BACUS PACKAGE INSPECTOR");
        panel.appendLine("----------------------");
        panel.appendLine(`Archivo: ${selected[0].fsPath}`);
        panel.appendLine(`Tamaño: ${data.length} bytes`);
        panel.appendLine(`Versión: 0x${version.toString(16)}`);
        panel.appendLine(`Manifiesto: ${manifestSize} bytes`);
        panel.appendLine(`Tabla: ${tableSize} bytes`);
        panel.appendLine(`Payload: ${payloadSize} bytes`);
        panel.appendLine("");
        panel.appendLine("MANIFEST");
        panel.appendLine(manifest);
        panel.show();
    }
    catch (error) {
        vscode.window.showErrorMessage(`No se pudo inspeccionar: ${String(error)}`);
    }
}
function activate(context) {
    context.subscriptions.push(vscode.commands.registerCommand("bacus.createPackage", createPackageProject), vscode.commands.registerCommand("bacus.validatePackage", validatePackage), vscode.commands.registerCommand("bacus.inspectPackage", inspectPackage), vscode.commands.registerCommand("bacus.buildPackage", buildPackage));
}
function deactivate() {
    // No hay recursos persistentes que liberar.
}
//# sourceMappingURL=extension.js.map