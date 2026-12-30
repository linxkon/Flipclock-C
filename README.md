# 折时 FlipClock

**[打开官方演示](https://flipclock.chucc.cn/)** · [下载离线版 V5.10](dist/FlipClock-V5.10.html) · [使用指南](docs/guide.md) · [更新日志](CHANGELOG.md)

把喜欢的照片变成一座翻页时钟。让雪落在数字上方，用指尖扫开积雪，或在起雾的玻璃上擦出一小片清晰的山谷。

[![落雪场景，雪山和松林前的磨砂翻页时钟](example/pic/落雪.jpg)](https://raw.githubusercontent.com/linxkon/Flipclock-C/main/example/video/落雪.mp4)

**[↓ 雪山落雪](https://raw.githubusercontent.com/linxkon/Flipclock-C/main/example/video/落雪.mp4)**　打开磨砂底板，等雪在卡片顶沿积起来，再用鼠标或手指沿着边缘扫过去。

## 给照片选一种天气

点击图片下载对应的 MP4 短片（每段约 4 秒，21–42 MB）。想亲手试试？[打开时钟](https://flipclock.chucc.cn/)，拖入一张照片，按 `W` 选择天气。首次打开是纯色背景，照片和设置保存在本机浏览器，无需注册。

| [↓ 山谷晨雾](https://raw.githubusercontent.com/linxkon/Flipclock-C/main/example/video/晨雾.mp4) | [↓ 草原细雨](https://raw.githubusercontent.com/linxkon/Flipclock-C/main/example/video/雨滴.mp4) |
| :--- | :--- |
| [![晨雾笼罩远山与树林](example/pic/晨雾.jpg)](https://raw.githubusercontent.com/linxkon/Flipclock-C/main/example/video/晨雾.mp4) | [![阴云下的草原与玻璃雨滴](example/pic/雨滴.jpg)](https://raw.githubusercontent.com/linxkon/Flipclock-C/main/example/video/雨滴.mp4) |
| 按住鼠标拖动，或用手指擦开雾气。停一会儿，擦过的地方会重新凝露。 | 在水珠密集处轻划，把相邻的雨滴推到一起，看它们汇成一滴。 |
| **[↓ 林间秋叶](https://raw.githubusercontent.com/linxkon/Flipclock-C/main/example/video/秋叶.mp4)** | **[↓ 古寺流萤](https://raw.githubusercontent.com/linxkon/Flipclock-C/main/example/video/萤火虫.mp4)** |
| [![秋林前的翻页时钟](example/pic/秋叶.jpg)](https://raw.githubusercontent.com/linxkon/Flipclock-C/main/example/video/秋叶.mp4) | [![夜色中屋檐旁的流萤](example/pic/萤火虫.jpg)](https://raw.githubusercontent.com/linxkon/Flipclock-C/main/example/video/萤火虫.mp4) |
| 划过画面扬起落叶。开启「翻页气流」后，按 `P` 预览翻页，看看叶子怎样随风偏转。 | 在屋檐和树枝旁移动鼠标或滑动手指，扰动暗处闪烁的萤光。 |

还可以选 **晴光**，让浮尘在光里飘动，或选 **寒霜**，擦开冰晶，看霜花慢慢长回来。喜欢照片本来的样子，选 **原片** 即可。晴光和细雨还支持[自动交替](docs/guide.md#试试晴雨交替)。

## 第一次使用

1. **选背景**　按 `B` 打开「背景与天气」，选择照片或[本地 MP4、WebM 视频](docs/guide.md#使用本地视频背景)。视频默认静音循环，也可以和照片一起按设定间隔轮播。
2. **试互动**　按 `W` 选天气，收起面板后再划动画面。想调节气流、照片推拉或鼠标视差，展开「动态交互」。晨雾和寒霜的擦拭效果由「手指擦拭」控制。
3. **摆放时钟**　按 `O` 进入「时钟」，点「编辑位置」，用鼠标或手指把时钟拖到照片留白处，点「完成」锁定。双击画面即可全屏。

**平板或触屏**　轻触画面唤出工具栏，从「背景与天气」或「时钟设置」进入面板。编辑位置时，拖动手势用于移动时钟，点「完成」后即可继续和天气互动。

**离线使用**　进入[离线文件页](dist/FlipClock-V5.10.html)，点击右上角的 Download raw file，用浏览器打开保存的 HTML。只需这一个文件。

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

**换浏览器或升级后，相册怎么带过去？** 相册按浏览器和页面路径保存。换设备、改文件名或从在线版切到离线版前，先按 `B`，在「备份与恢复」中点「导出备份」。到新页面后选择「恢复备份」。备份包含未加密的原始图片和视频，恢复会替换目标相册，请先备份已有内容。详见[迁移与备份](docs/guide.md#迁移与备份)。

<details>
<summary>本地开发与代码入口</summary>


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

构建结果为 `dist/FlipClock-V5.10.html`。浏览器测试、兼容性说明和渲染细节见[开发与测试](docs/development.md)。

| 要修改的功能 | 代码入口 |
| --- | --- |
| 页面布局、设置和快捷键 | [index.html](index.html)、[src/main.js](src/main.js)、[样式](src/styles/) |
| 计时与翻页 | [src/clock/](src/clock/) |
| 相册、存储与备份 | [src/album/](src/album/) |
| 天气切换与性能调节 | [src/scenes/](src/scenes/) |
| 天气效果与自然演变 | [src/weather/](src/weather/)、[src/climate/](src/climate/) |
| 玻璃、光照与照片空间感 | [src/environment/](src/environment/)、[src/depth/](src/depth/) |

</details>
