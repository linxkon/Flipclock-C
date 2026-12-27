# 折时 FlipClock

一个可以离线使用的翻页时钟。用自己的照片做背景，给每张照片搭配天气，或让相册自动轮播。照片和设置保存在本机浏览器，无需注册。

**[在线体验](https://flipclock.chucc.cn/)** · [V5.8 离线版](dist/FlipClock-V5.8.html) · [使用指南](docs/guide.md) · [更新日志](CHANGELOG.md)

## 第一次使用

- **在线使用**　打开[演示页面](https://flipclock.chucc.cn/)即可看时间。初次打开是纯色背景。
- **离线使用**　进入 GitHub 上的[离线文件页](dist/FlipClock-V5.8.html)，点击右上角的下载按钮（Download raw file），用浏览器打开保存的 `FlipClock-V5.8.html`。只需这一个文件。

想把照片变成动态背景，可以从落雪效果开始。

1. **添加照片**　按 `B` 打开「背景与天气」，点「选择一张或多张图片」，也可以直接把照片拖到页面上。
2. **试试落雪**　在同一面板选择「落雪」，按 `Esc` 收起面板。等卡片顶沿积起雪后，用鼠标或手指划过顶沿扫雪。
3. **摆放时钟**　按 `O` 打开「时钟」，点「编辑位置」，拖到合适的位置后点「完成」。

触屏设备上，轻触画面即可唤出工具栏，从「背景与天气」或「时钟设置」进入相同的面板。

## 演示视频

点击动图查看完整的 1080p 演示。

| 雪山落雪 · 9 秒 | 古寺流萤 · 9 秒 | 秋叶设置 · 14 秒 |
| :---: | :---: | :---: |
| [![雪花落在翻页时钟上](docs/demos/snow.webp)](https://cdn.jsdelivr.net/gh/linxkon/Flipclock-C@4384156/docs/demos/snow.mp4) | [![流萤在屋檐和树枝间闪烁](docs/demos/fireflies.webp)](https://cdn.jsdelivr.net/gh/linxkon/Flipclock-C@4384156/docs/demos/fireflies.mp4) | [![在背景与天气面板调整秋叶强度和粒子大小](docs/demos/settings.webp)](https://cdn.jsdelivr.net/gh/linxkon/Flipclock-C@4384156/docs/demos/settings.mp4) |

## 常用操作

| 想做什么 | 怎么操作 |
| --- | --- |
| 显示或隐藏秒数 | 按 `S` |
| 切换 12 / 24 小时制 | 按 `H` |
| 全屏显示 | 按 `F` 或双击画面 |
| 切换照片 | 按 `←` 或 `→` |
| 调整天气或画质 | 按 `W` 直达天气选项 |
| 查看全部快捷键 | 按 `?` |

更多操作见[晴雨交替](docs/guide.md#试试晴雨交替)、[画质与耗电](docs/guide.md#画质与耗电)和[快捷键与手势](docs/guide.md#快捷键与手势)。

## 常见问题

**为什么看不到天气动画？** 先添加照片，再检查「显示天气」是否开启，选择「原片」以外的天气并调高强度。系统开启「减少动态效果」也会暂停动画。

**换浏览器或升级后，相册怎么带过去？** 相册按浏览器和页面路径保存。换设备、改文件名或从在线版切到离线版前，先按 `B`，在「备份与恢复」中点「导出备份」。到新页面后选择「恢复备份」。备份包含未加密的原图，恢复会替换目标相册，请先备份已有内容。详见[迁移与备份](docs/guide.md#迁移与备份)。

## 本地开发

建议使用 Node.js 22 或 24。只想使用时钟可以直接打开 [dist 目录](dist/) 中的 HTML，根目录的 `index.html` 供开发服务器使用。

```sh
git clone https://github.com/linxkon/Flipclock-C.git
cd Flipclock-C
npm ci
npm run dev
```

打开终端中 Vite 打印的本地地址。修改后，在项目根目录运行单元测试并构建离线版。

```sh
npm test
npm run build
```

构建结果为 `dist/FlipClock-V5.8.html`。浏览器测试、兼容性说明和渲染细节见[开发与测试](docs/development.md)。

| 要修改的功能 | 代码入口 |
| --- | --- |
| 页面布局、设置和快捷键 | [index.html](index.html)、[src/main.js](src/main.js)、[样式](src/styles/) |
| 计时与翻页 | [src/clock/](src/clock/) |
| 相册、存储与备份 | [src/album/](src/album/) |
| 天气切换与性能调节 | [src/scenes/](src/scenes/) |
| 天气效果与自然演变 | [src/weather/](src/weather/)、[src/climate/](src/climate/) |
| 玻璃、光照与照片空间感 | [src/environment/](src/environment/)、[src/depth/](src/depth/) |
