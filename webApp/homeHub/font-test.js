const fs = require("fs");
const path = require("path");
const { createCanvas, registerFont } = require("canvas");

const fontPath = path.join(__dirname, "fonts", "hanchan16px.ttf");

console.log("字体路径:", fontPath);
console.log("字体存在:", fs.existsSync(fontPath));

try {
    registerFont(fontPath, {
        family: "hanchan16px"
    });

    console.log("registerFont 成功");
} catch (err) {
    console.error("registerFont 失败:");
    console.error(err);
}

const canvas = createCanvas(400, 100);
const ctx = canvas.getContext("2d");

ctx.fillStyle = "white";
ctx.fillRect(0, 0, 400, 100);

ctx.fillStyle = "black";
ctx.font = '16px "hanchan16px"';

console.log("font:", ctx.font);
console.log(
    "文字宽度:",
    ctx.measureText("代办提示").width
);

ctx.fillText("代办提示", 10, 30);
ctx.fillText("中文测试 ABC 123", 10, 60);

fs.writeFileSync(
    path.join(__dirname, "font-test.png"),
    canvas.toBuffer("image/png")
);

console.log("已生成 font-test.png");