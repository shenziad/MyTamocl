# TamoCl 番茄钟（Firebase 云同步版）

一个纯前端番茄钟项目，支持本地使用，也支持 Firebase 云同步（手机和电脑可同步）。

## 功能

- 四种番茄模式：
  - 基本番茄：25 分钟，1.0 币
  - 作业番茄：25 分钟，0.8 币
  - 黄金番茄：25 分钟，1.2 币
  - 超级番茄：25 分钟，2.0 币
- 支持调整计时分钟数，番茄币按比例结算：
  - 结算公式：基础币值 × 时长 / 25
- 记录当前番茄币、累计番茄币、完成次数
- 可添加自定义奖励并兑换番茄币
- 支持手动添加番茄币（可写备注，便于补录）
- 内置 3 条预设奖励
- 本地存储（LocalStorage）
- Google 登录 + Firestore 云同步

## 快速使用

1. 直接打开 index.html
2. 右上角点击 Google 登录（已配置 Firebase 时）
3. 在手机和电脑上登录同一个 Google 账号即可同步

## GitHub Pages 发布

1. 在 GitHub 新建一个仓库
2. 把当前目录全部文件推送到仓库根目录
3. 打开仓库设置 Settings -> Pages
4. Build and deployment 选择 Deploy from a branch
5. Branch 选择 main（或 master）+ /(root)
6. 保存后等待 1-2 分钟，访问生成的网址

说明：
- 项目是纯静态页面，已可直接用于 GitHub Pages
- 项目包含 .nojekyll，避免 Jekyll 处理导致静态资源问题

## Firebase 配置步骤

1. 打开 Firebase 控制台，创建项目
2. 在 Authentication 中启用 Google 登录
3. 创建 Firestore 数据库
4. 在项目中添加 Web App，复制配置
5. 编辑 firebase-config.js，把 window.FIREBASE_CONFIG 从 null 改成你的配置对象
6. 重新打开页面并登录

GitHub Pages 场景额外要做：
1. 在 Firebase Authentication -> Settings -> Authorized domains 里添加你的 GitHub Pages 域名（例如 yourname.github.io）
2. Firestore Rules 保持为仅允许当前登录用户读写自己的 users/{uid}

## 推荐 Firestore 安全规则

在 Firestore Rules 中配置为仅允许用户读写自己的文档：

```txt
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
  }
}
```

## 同步说明

- 云端文档路径：users/{uid}
- 同一账号多设备会自动同步
- 如果一端正在计时，另一端有更新，会在你暂停/重置/结束后应用，避免打断当前计时
- 手动添加番茄币也会同步到云端

## 目录结构

- index.html：页面结构和 Firebase SDK 引入
- styles.css：样式和动画
- script.js：计时、奖励、登录、云同步逻辑
- firebase-config.js：Firebase 配置（需手动填写）
- .nojekyll：GitHub Pages 静态部署兼容文件
