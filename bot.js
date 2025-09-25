// bot.js
import makeWASocket, { useMultiFileAuthState } from "@whiskeysockets/baileys"
import qrcode from "qrcode-terminal"
import dotenv from "dotenv"
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

dotenv.config()

// --- Setup __dirname in ES module ---
const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// --- Load commands dynamically ---
const commands = {}
const commandsPath = path.join(__dirname, "commands")

if (fs.existsSync(commandsPath)) {
    const files = fs.readdirSync(commandsPath).filter(f => f.endsWith(".js"))
    for (const file of files) {
        const { default: command } = await import(`./commands/${file}`)
        if (command && command.name) {
            commands[command.name] = command
        }
    }
}

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState("auth_info")

    const sock = makeWASocket({
        auth: state,
    })

    // --- Connection update & QR code ---
    sock.ev.on("connection.update", (update) => {
        const { connection, lastDisconnect, qr } = update

        if (qr) {
            qrcode.generate(qr, { small: true }) // show QR in terminal
        }

        if (connection === "open") {
            console.log("✅ WhatsApp bot connected!")
        } else if (connection === "close") {
            console.log("❌ Connection closed, reconnecting...")
            startBot()
        }
    })

    console.log("🔎 NODE:", process.version)
console.log("🔎 OPENAI_KEY loaded:", !!process.env.OPENAI_API_KEY)
console.log("🔎 Commands available:", Object.keys(commands))

    sock.ev.on("creds.update", saveCreds)

    // --- Handle incoming messages ---
    sock.ev.on("messages.upsert", async ({ messages }) => {
        const msg = messages[0]
        if (!msg.message || !msg.key.remoteJid) return

        const from = msg.key.remoteJid
        const isGroup = from.endsWith("@g.us")
        const text =
            msg.message.conversation ||
            msg.message.extendedTextMessage?.text ||
            ""

        if (!text.startsWith(".")) return // ✅ Commands must start with "."

        const [cmd, ...args] = text.slice(1).trim().split(/\s+/)
        const command = commands[cmd.toLowerCase()]

        if (command) {
            try {
                // ⏳ Reaction while working
                await sock.sendMessage(from, {
                    react: { text: "⏳", key: msg.key },
                })

                await command.execute(sock, msg, args)

                // ✅ Success reaction
                await sock.sendMessage(from, {
                    react: { text: "✅", key: msg.key },
                })
            } catch (err) {
                console.error(err)
                await sock.sendMessage(from, {
                    react: { text: "❌", key: msg.key },
                })
                await sock.sendMessage(from, {
                    text: "⚠️ Error while executing command.",
                })
            }
        }
    })
}

startBot()
