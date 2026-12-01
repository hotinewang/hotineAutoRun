const express = require("express");
const fs = require("fs");
const path = require("path");
const { createCanvas, registerFont, loadImage } = require("canvas");
const bmp = require("bmp-js");
const fontPath1 = path.join(__dirname, "fonts", "zpix12px.ttf");
const fontPath2 = path.join(__dirname, "fonts", "HarmonyOS_SansSC_Light.ttf");
const qrPath = path.join(__dirname, "todo_url.png");
//console.log("字体文件是否存在？", fs.existsSync(fontPath)); // 如果输出 false，说明路径错了


const app = express();

const PORT = 9988;

const TODO_FILE = path.join(__dirname, "todo.txt");

// ======================
// 待办事项管理函数
// ======================

/**
 * 读取待办事项
 * 返回内存中的待办事项列表
 */
function readTodo() {
    if (!fs.existsSync(TODO_FILE)) {
        return [];
    }

    return fs.readFileSync(
        TODO_FILE,
        "utf8"
    )
        .split("\n")
        .filter(x => x.trim())
        .map((line) => {
            try {
                return JSON.parse(line);
            } catch (e) {
                console.error("解析待办事项失败:", line);
                return null;
            }
        })
        .filter(Boolean);
}

/**
 * 保存待办事项（全量覆盖）
 * 自动处理时间戳和字段补齐
 */
function saveTodo(list) {
    let now = Date.now();
    let txt = list.map((t) => {
        let todoObj = {
            id: t.id || now,
            content: t.content || "",
            createdAt: t.createdAt || now,
            done: !!t.done,
            updated: now
        };

        // 只有当存在时才写入可选字段
        if (t.completedAt !== undefined) {
            todoObj.completedAt = t.completedAt;
        }
        if (t.priority !== undefined) {
            todoObj.priority = t.priority;
        }

        return JSON.stringify(todoObj);
    }).join("\n");

    fs.writeFileSync(TODO_FILE, txt);
}

/**
 * 获取最后更新时间（毫秒）
 */
function getLastUpdateTime() {
    let todos = readTodo();
    if (todos.length === 0) {
        return 0;
    }
    // 取所有事项中更新时间的的最大值，或者直接用最新的一条
    let maxUpdated = Math.max(...todos.map(t => t.updated || t.createdAt || 0));
    return maxUpdated;
}

/**
 * 获取待办事项数量
 */
function getTodoCount() {
    return readTodo().length;
}

// ======================
// 中间件
// ======================

app.use(express.urlencoded({
    extended: true
}));

app.use(express.json());


// ======================
// 内存数据采集区
// ======================

let collectData = {
    time: new Date(),
    lastUpdateTime: 0,
    weather: {
        temp: 25,
        humidity: 50
    },
    nas: {
        cpu: 0,
        diskTemp: 0
    },
    ha: {}
};


// ======================
// API接口
// ======================

// 获取所有待办事项
app.get("/api/todos", (req, res) => {
    const todos = readTodo();
    res.json(todos);
});

// 全量同步接口（前端所有的 添加、修改、删除、排序、勾选 均通过此接口同步覆盖）
app.post("/api/todos/sync", (req, res) => {
    const newTodos = req.body;

    if (!Array.isArray(newTodos)) {
        return res.status(400).json({ error: "数据格式不正确，必须为数组" });
    }

    console.log("========== 收到全量同步请求 ==========");
    console.log("待办总数:", newTodos.length);

    // 直接持久化覆盖
    saveTodo(newTodos);

    // 更新最后更新时间
    collectData.lastUpdateTime = getLastUpdateTime();

    res.json({ success: true });
});


// ======================
// 待办页面
// ======================

app.get("/todo", (req, res) => {
    // 直接返回静态HTML文件
    const html = fs.readFileSync(
        path.join(__dirname, "todo.html"),
        "utf8"
    );
    res.send(html);
});


// ======================
// 数据采集接口
// ======================

app.get("/collect", (req, res) => {
    collectData.time = new Date();
    collectData.lastUpdateTime = getLastUpdateTime();

    res.json(collectData);
});


// ======================
// 更新时间接口
// ======================

app.get("/render/updatetime", (req, res) => {
    res.send(getLastUpdateTime().toString());
});


// ======================
// ePaper 渲染 - 400x300
// ======================

app.get("/render/epaper", async (req, res) => {
    const width = 400;
    const height = 300;

    registerFont(fontPath1, {
        family: "Zpix"
    });
    registerFont(fontPath2, {
        family: "HWSans"
    });

    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext("2d");

    // 白底
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, width, height);

    // 标题栏：黑底白字
    const titleHeight = 60;
    ctx.fillStyle = "black";
    ctx.fillRect(0, 0, width, titleHeight);
    // ======================
    // 左上角二维码
    // ======================
    try {
        const qrImage = await loadImage(qrPath);

        // 关闭插值，保证二维码像素清晰
        ctx.imageSmoothingEnabled = false;

        // 左上角 60 × 60
        ctx.drawImage(qrImage, 0, 0, 60, 60);

    } catch (err) {
        console.error("二维码加载失败:", err.message);
    }

    ctx.fillStyle = "white";
    //ctx.font = "20px sans-serif";
    ctx.font = '48px "Zpix"';

    // 左侧：代办提示
    ctx.fillText("待办提示", 65, 42);

    // 右侧：今日日期
    let today = new Date();
    ctx.font = '16px "Zpix"';
    ctx.fillText(today.toLocaleDateString('zh-CN'), width - 110, 50);

    // 待办事项区域
    let todos = readTodo();

    // 先过滤掉已完成的，再按 priority 升序排序
    let activeTodos = todos.filter(t => !t.done);
    activeTodos.sort((a, b) => {
        let priorityA = (a.priority !== undefined && a.priority !== null) ? a.priority : 999;
        let priorityB = (b.priority !== undefined && b.priority !== null) ? b.priority : 999;
        return priorityA - priorityB;
    });

    ctx.font = '20px "HWSans"';
    ctx.fillStyle = "black";

    let startY = titleHeight + 25;

    // 最多显示 x 条实际待办
    const maxItems = 7;

    // 取前 x 条
    const displayTodos = activeTodos.slice(0, maxItems);

    displayTodos.forEach((t, i) => {
        let mark = "□";
        let content = t.content || "";

        // 文本截断：如果文字超过限制，用 "..." 替换
        const maxTextWidth = width - 40;
        let textWidth = ctx.measureText(`${mark} ${content}`).width;

        if (textWidth > maxTextWidth) {
            const availableChars =
                Math.max(
                    1,
                    Math.floor(
                        content.length * (maxTextWidth / textWidth) - 2
                    )
                );

            content =
                content.substring(0, availableChars) + "...";
        }

        ctx.fillText(
            `${mark} ${content}`,
            20,
            startY + i * 25
        );
    });

    // 如果未完成待办超过 x 条，第 x+1 行显示还有多少条
    if (activeTodos.length > maxItems) {
        const remaining = activeTodos.length - maxItems;

        ctx.fillText(
            `还有 ${remaining} 条，扫码处理。`,
            20,
            startY + maxItems * 25
        );
    }

    // 右下角显示刷新时间
    //ctx.font = "12px sans-serif";
    ctx.font = '12px "HWSans"';
    ctx.fillStyle = "black";
    let updateTime = new Date();
    ctx.fillText(`刷新时间：${updateTime.toLocaleString('zh-CN')}`, width - 185, height - 10);

    // ==================== 1-bit BMP 转换逻辑 ====================
    const imgData = ctx.getImageData(0, 0, width, height);
    const pixels = imgData.data;

    // BMP 标准要求：每行的字节数必须是 4 的倍数
    const rowBytes = Math.ceil(width / 32) * 4;
    const dataBuffer = Buffer.alloc(rowBytes * height, 0);

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const idx = (y * width + x) * 4;
            // 计算灰度值
            const gray = pixels[idx] * 0.299 + pixels[idx + 1] * 0.587 + pixels[idx + 2] * 0.114;

            //-------------------------------------------------------------------------
            // 阈值判断：暗色设为黑色（1），亮色为白色（0） 
            // 中性gray < 128--------------------------------
            if (gray < 128) {
                const byteIndex = y * rowBytes + Math.floor(x / 8);
                const bitPosition = 7 - (x % 8);
                dataBuffer[byteIndex] |= (1 << bitPosition);
            }
        }
    }

    // 构建 1-bit BMP 文件结构 (File Header + Info Header + Palette + Pixel Data)
    const imageSize = rowBytes * height;
    const fileSize = 54 + 8 + imageSize;
    const bmpBuf = Buffer.alloc(fileSize);

    // --- BMP File Header (14 bytes) ---
    bmpBuf.write('BM', 0);
    bmpBuf.writeUInt32LE(fileSize, 2);
    bmpBuf.writeUInt32LE(0, 6);
    bmpBuf.writeUInt32LE(62, 10); // 像素数据偏移量 (14 + 40 + 8 = 62)

    // --- BMP Info Header (40 bytes) ---
    bmpBuf.writeUInt32LE(40, 14);
    bmpBuf.writeInt32LE(width, 18);
    bmpBuf.writeInt32LE(-height, 22); // 负数表示 Top-down 正向图像，避免上下颠倒
    bmpBuf.writeUInt16LE(1, 26);
    bmpBuf.writeUInt16LE(1, 28);    // 1-bit 位深度
    bmpBuf.writeUInt32LE(0, 30);    // 不压缩
    bmpBuf.writeUInt32LE(imageSize, 34);
    bmpBuf.writeInt32LE(2835, 38);
    bmpBuf.writeInt32LE(2835, 42);
    bmpBuf.writeUInt32LE(2, 46);
    bmpBuf.writeUInt32LE(2, 50);

    // --- Color Palette (8 bytes: 2 colors, BGRA) ---
    // 颜色 0: 白色 (255, 255, 255)
    bmpBuf.writeUInt8(255, 54); bmpBuf.writeUInt8(255, 55); bmpBuf.writeUInt8(255, 56); bmpBuf.writeUInt8(0, 57);
    // 颜色 1: 黑色 (0, 0, 0)
    bmpBuf.writeUInt8(0, 58); bmpBuf.writeUInt8(0, 59); bmpBuf.writeUInt8(0, 60); bmpBuf.writeUInt8(0, 61);

    // 写入像素数据
    dataBuffer.copy(bmpBuf, 62);

    res.setHeader("Content-Type", "image/bmp");
    res.send(bmpBuf);
});


// ======================
// ePaper 渲染 - 自定义尺寸
// ======================

app.get("/render/epaper2", (req, res) => {
    //------------------
});



// ======================

app.listen(PORT, '0.0.0.0', () => {
    console.log(`homeHub running: http://localhost:${PORT}/todo`);
});