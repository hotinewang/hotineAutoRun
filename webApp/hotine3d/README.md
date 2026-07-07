# Hotine3D - 3D City Visualization Framework

基于 Three.js 的 3D 城市可视化框架，提供可扩展的架构和功能。

## 功能特性

- ✅ **Three.js 引擎集成**：使用最新的 Three.js 3D 引擎
- ✅ **自动缩放**：网页缩放时自动调整 3D 视窗
- ✅ **摄像机控制器**：内置 OrbitControls，支持鼠标交互
- ✅ **更新函数**：提供可扩展的 update 和 onCustomUpdate 方法
- ✅ **简单城市场景**：自动生成随机建筑和街道
- ✅ **动画效果**：建筑呼吸动画和自动旋转
- ✅ **响应式设计**：支持各种屏幕尺寸和设备
- ✅ **阴影效果**：完整的阴影渲染系统

## 项目结构

```
hotine3d/
├── index.html          # 主 HTML 文件
├── hotine3d.js         # 核心框架代码
└── README.md           # 项目文档
```

## 快速开始

### 1. 直接在浏览器中打开

由于使用了 ES6 模块，建议使用本地服务器：

```bash
# 使用 Python
python -m http.server 8000

# 使用 Node.js http-server
npx http-server

# 使用 VS Code Live Server
# 右键 index.html -> Open with Live Server
```

然后访问 `http://localhost:8000`

### 2. 基本使用

```javascript
import { Hotine3D } from './hotine3d.js';

// 初始化应用
const app = new Hotine3D({
    container: 'canvas-container',
    loadingElement: 'loading'
});

// 开始动画
app.start();
```

## API 文档

### 构造函数

```javascript
new Hotine3D(options)
```

**参数：**
- `options.container` (string): Canvas 容器 ID，默认 'canvas-container'
- `options.loadingElement` (string): 加载元素 ID，默认 'loading'
- `options.bgColor` (number): 背景色
- `options.cameraPosition` (object): 摄像机初始位置 {x, y, z}
- `options.citySize` (number): 城市大小

### 方法

#### start()
开始动画循环。

#### stop()
停止动画循环。

#### getCameraController()
获取摄像机控制器实例。

#### getCamera()
获取摄像机对象。

#### getRenderer()
获取渲染器实例。

#### getScene()
获取场景对象。

#### setCameraPosition(x, y, z)
设置摄像机位置。

#### setAutoRotate(enabled)
设置自动旋转开关。

#### getTime()
获取当前运行时间（秒）。

### 自定义扩展

可以通过继承 `Hotine3D` 类来扩展功能：

```javascript
class CustomCity extends Hotine3D {
    constructor(options) {
        super(options);
    }

    // 重写自定义更新逻辑
    onCustomUpdate(time) {
        // 在这里添加自定义逻辑
        // 例如：粒子效果、天气系统等
    }
}

// 使用自定义类
const app = new CustomCity({
    container: 'canvas-container'
});
app.start();
```

## 功能说明

### 摄像机控制器

- **鼠标左键**：旋转视角
- **鼠标右键**：平移视角
- **鼠标滚轮**：缩放
- **自动旋转**：默认开启，可关闭

### 场景元素

- **建筑物**：150 个随机生成的建筑，带有呼吸动画
- **街道**：网格状道路系统
- **灯光**：环境光、方向光、半球光、点光源
- **阴影**：完整阴影支持

### 响应式设计

- 监听窗口大小变化
- 自动调整相机和渲染器
- 防抖处理，避免频繁重绘

## 浏览器支持

- Chrome (推荐)
- Firefox
- Safari
- Edge

需要支持 ES6 模块和 WebGL。

## 性能优化

- 使用 `requestAnimationFrame` 进行动画循环
- 阴影贴图分辨率优化
- 像素比限制（最大 2x）
- 防抖处理窗口缩放事件

## 扩展方向

可以基于此框架添加以下功能：

- 🏢 详细的建筑模型
- 🌤️ 天气系统（雨、雪、雾）
- ✨ 粒子效果
- 📊 数据可视化
- 🚗 交通系统
- 🏙️ 地形系统
- 🌍 环境光照变化

## 许可证

MIT License