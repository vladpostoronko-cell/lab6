"use strict";

// Общий класс асинхронных запросов (AJAX).
class AjaxClient {
    static request(method, url, params = null, signal = null) {
        return new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open(method, url, true);
            xhr.timeout = 10000;
            xhr.setRequestHeader("Accept", "application/json");

            if (method === "POST") {
                xhr.setRequestHeader("Content-Type", "application/x-www-form-urlencoded;charset=UTF-8");
            }

            const abort = () => xhr.abort();
            if (signal?.aborted) {
                reject(new DOMException("Запрос отменён", "AbortError"));
                return;
            }
            signal?.addEventListener("abort", abort, { once: true });

            xhr.onload = () => {
                let response;
                try {
                    response = JSON.parse(xhr.responseText);
                } catch {
                    reject(new Error("Сервер вернул не JSON. Проверьте запуск PHP-сервера."));
                    return;
                }
                if (xhr.status >= 200 && xhr.status < 300) {
                    resolve(response);
                } else {
                    reject(new Error(response.error || "Ошибка сервера: " + xhr.status));
                }
            };
            xhr.onerror = () => reject(new Error("Нет соединения с сервером. Проверьте его запуск."));
            xhr.ontimeout = () => reject(new Error("Время ожидания ответа истекло."));
            xhr.onabort = () => reject(new DOMException("Запрос отменён", "AbortError"));
            xhr.onloadend = () => signal?.removeEventListener("abort", abort);

            xhr.send(params ? new URLSearchParams(params).toString() : null);
        });
    }

    static post(params, signal = null) {
        return this.request("POST", "ajax.php", params, signal);
    }

    // Два статических файла из задания 7.3.2.
    static json(path) {
        return this.request("GET", path);
    }
}

// Сохранение JSON в настоящих cookies, а не localStorage.
// Base64url уменьшает размер по сравнению с URI-кодированием кириллицы;
// записи делятся на части, чтобы не превысить лимит одной cookie.
class CookieStore {
    static path = location.pathname.replace(/[^/]*$/, "") || "/";
    static prefix = "lr6_";

    static getRaw(name) {
        const prefix = this.prefix + name + "=";
        const part = document.cookie.split(";").map(item => item.trim()).find(item => item.startsWith(prefix));
        return part ? part.slice(prefix.length) : null;
    }

    static setRaw(name, value, seconds = 30 * 24 * 60 * 60) {
        document.cookie = this.prefix + name + "=" + value +
            "; Max-Age=" + seconds + "; Path=" + this.path + "; SameSite=Lax" +
            (location.protocol === "https:" ? "; Secure" : "");
    }

    static encode(value) {
        const bytes = new TextEncoder().encode(JSON.stringify(value));
        const binary = Array.from(bytes, byte => String.fromCharCode(byte)).join("");
        return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    }

    static decode(encoded) {
        const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
        const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
        return JSON.parse(new TextDecoder().decode(bytes));
    }

    static save(name, value) {
        try {
            const encoded = this.encode(value);
            const chunks = encoded.match(/.{1,3000}/g) || [""];
            const oldCount = Math.min(8, Number(this.getRaw(name + "_count")) || 0);
            // Все учебные результаты помещаются в этот предел.
            if (chunks.length > 8) return false;
            chunks.forEach((chunk, i) => this.setRaw(name + "_" + i, chunk));
            for (let i = chunks.length; i < oldCount; i++) {
                this.setRaw(name + "_" + i, "", 0);
            }
            this.setRaw(name + "_count", String(chunks.length));
            return this.read(name) !== null;
        } catch {
            return false;
        }
    }

    static read(name) {
        try {
            const count = Number(this.getRaw(name + "_count"));
            if (!Number.isInteger(count) || count < 1 || count > 8) return null;
            const chunks = Array.from({ length: count }, (_, i) => this.getRaw(name + "_" + i));
            if (chunks.some(chunk => chunk === null)) return null;
            return this.decode(chunks.join(""));
        } catch {
            return null;
        }
    }
}

function element(tag, className = "", text = "") {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
}

function setStatus(node, text, error = false) {
    node.textContent = text;
    node.classList.toggle("is-error", error);
}

function formatDate(date) {
    if (typeof date === "string") {
        const parts = date.split("-");
        if (parts.length === 3) return parts.reverse().join(".");
    }
    return new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
}

function hasAllWords(text, query) {
    const words = String(query).toLocaleLowerCase("ru").trim().split(/\s+/).filter(Boolean);
    const source = String(text).toLocaleLowerCase("ru");
    return words.every(word => source.includes(word));
}
