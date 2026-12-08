const TOOLS = [
  {
    id: "node", name: "Node.js", letter: "N", tone: "green", kind: "运行时 · core",
    group: "runtime", groupLabel: "运行时", recommended: true,
    current: "24.21.0", latest: "24.21.0", status: "active",
    source: "全局配置", sourcePath: "~/.config/mise/config.toml",
    requested: "24", bins: ["node", "npm", "npx"],
    note: "由全局配置请求 24，当前版本生效。",
    versions: [
      { version: "24.21.0", state: "active" },
      { version: "22.21.1", state: "installed" },
      { version: "20.19.4", state: "installed" },
      { version: "18.20.8", state: "installed" }
    ]
  },
  {
    id: "bun", name: "Bun", letter: "B", tone: "amber", kind: "运行时 · core",
    group: "runtime", groupLabel: "运行时",
    current: "1.4.5", latest: "1.4.5", status: "installed",
    source: "全局配置", sourcePath: "~/.config/mise/config.toml",
    requested: "latest", bins: ["bun", "bunx"],
    note: "由全局配置请求 latest，已是最新。",
    versions: [
      { version: "1.4.5", state: "installed" },
      { version: "1.3.9", state: "installed" }
    ]
  },
  {
    id: "pnpm", name: "pnpm", letter: "P", tone: "accent", kind: "包管理器 · core",
    group: "package", groupLabel: "包管理",
    current: "12.7.0", latest: "12.27.0", status: "upgrade",
    source: "全局配置", sourcePath: "~/.config/mise/config.toml",
    requested: "latest", bins: ["pnpm", "pnpx"],
    note: "可升级到 12.27.0；升级不会影响其他 Node 版本。",
    versions: [
      { version: "12.7.0", state: "active" },
      { version: "10.28.0", state: "installed" }
    ]
  },
  {
    id: "java", name: "Java", letter: "J", tone: "amber", kind: "JDK · core",
    group: "jvm", groupLabel: "JVM", recommended: true,
    editionLabel: "发行版",
    editions: [
      { id: "temurin", label: "Temurin" },
      { id: "openjdk", label: "OpenJDK" },
      { id: "zulu", label: "Zulu" }
    ],
    defaultEdition: "temurin",
    current: "temurin-25.0.4+101.0.LTS", latest: "temurin-25.0.4+101.0.LTS", status: "active",
    source: "全局配置", sourcePath: "~/.config/mise/config.toml",
    requested: "temurin-25.0.4+101.0.LTS", bins: ["java", "javac", "jshell"],
    note: "Temurin LTS，当前 JAVA_HOME 由 mise 提供。",
    versions: [
      { version: "temurin-25.0.4+101.0.LTS", state: "active" },
      { version: "temurin-17.0.20+101", state: "installed" },
      { version: "temurin-21.0.9+10.0.LTS", state: "installed" }
    ]
  },
  {
    id: "maven", name: "Maven", letter: "M", tone: "violet", kind: "构建工具 · core",
    group: "build", groupLabel: "构建",
    current: "3.9.11", latest: "3.9.11", status: "installed",
    source: "全局配置", sourcePath: "~/.config/mise/config.toml",
    requested: "3.9", bins: ["mvn"],
    note: "由全局配置请求 3.9，已固定小版本。",
    versions: [
      { version: "3.9.11", state: "active" },
      { version: "3.9.9", state: "installed" }
    ]
  },
  {
    id: "gradle", name: "Gradle", letter: "G", tone: "green", kind: "构建工具 · core",
    group: "build", groupLabel: "构建",
    current: "—", latest: "9.3.0", status: "missing",
    source: "未配置", sourcePath: "—",
    requested: "9.3", bins: ["gradle"],
    note: "尚未安装；只在需要时加入清单，不影响已有 JDK。",
    versions: []
  },
  {
    id: "python", name: "Python", letter: "Py", tone: "blue", kind: "运行时 · core",
    group: "runtime", groupLabel: "运行时", recommended: true,
    editionLabel: "实现",
    editions: [
      { id: "cpython", label: "CPython" },
      { id: "pypy", label: "PyPy" }
    ],
    defaultEdition: "cpython",
    current: "—", latest: "3.13.9", status: "missing",
    source: "未配置", sourcePath: "—",
    requested: "3.13", bins: ["python", "pip"],
    note: "尚未安装；可选 CPython 或 PyPy，也可以只装 uv 管理虚拟环境。",
    versions: []
  },
  {
    id: "uv", name: "uv", letter: "UV", tone: "violet", kind: "包管理器 · aqua",
    group: "package", groupLabel: "包管理",
    current: "—", latest: "0.9.8", status: "missing",
    source: "未配置", sourcePath: "—",
    requested: "latest", bins: ["uv", "uvx"],
    note: "Python 的包与项目管理器；可以单独安装，不要求同时装 Python。",
    versions: []
  },
  {
    id: "rust", name: "Rust", letter: "RS", tone: "rust", kind: "工具链 · core",
    group: "runtime", groupLabel: "运行时",
    current: "—", latest: "1.93.0", status: "missing",
    source: "未配置", sourcePath: "—",
    requested: "stable", bins: ["rustc", "cargo", "rustup"],
    note: "Rust stable 工具链；只在需要时安装。",
    versions: []
  }
];

const PRESETS = [
  {
    id: "web", name: "Web 全栈", icon: "JS", tone: "",
    category: "web", tag: "常用",
    desc: "Node、Bun、pnpm 与 Python，覆盖前后端日常开发。",
    tools: [
      { id: "node", version: "24.21.0", state: "installed" },
      { id: "bun", version: "1.4.5", state: "installed" },
      { id: "pnpm", version: "12.27.0", state: "upgrade" },
      { id: "python", version: "3.13.9", state: "missing", edition: "cpython" }
    ]
  },
  {
    id: "java", name: "Java 后端", icon: "JV", tone: "java",
    category: "java", tag: "常用",
    desc: "Temurin JDK、Maven、Gradle，按需要再带上 Node。",
    tools: [
      { id: "java", version: "temurin-25.0.4+101.0.LTS", state: "installed", edition: "temurin" },
      { id: "maven", version: "3.9.11", state: "installed" },
      { id: "gradle", version: "9.3.0", state: "missing" },
      { id: "node", version: "24.21.0", state: "installed" }
    ]
  },
  {
    id: "python", name: "Python 服务", icon: "PY", tone: "python",
    category: "python", tag: "轻量",
    desc: "Python 3.13 与 uv；只装解释器也可以。",
    tools: [
      { id: "python", version: "3.13.9", state: "missing", edition: "cpython" },
      { id: "uv", version: "0.9.8", state: "missing" }
    ]
  },
  {
    id: "rust", name: "Rust 工具链", icon: "RS", tone: "rust",
    category: "rust", tag: "专项",
    desc: "Rust stable 与 Cargo；适合系统与 CLI 开发。",
    tools: [
      { id: "rust", version: "1.93.0", state: "missing" }
    ]
  }
];

const STATUS_META = {
  active: { label: "使用中", tone: "green" },
  installed: { label: "已安装", tone: "out" },
  upgrade: { label: "可升级", tone: "amber" },
  missing: { label: "未安装", tone: "out" }
};

const CONFIG = {
  mise: {
    version: "2026.12.4",
    latest: "2026.12.6",
    method: "WinGet",
    selfUpdate: false,
    binary: "C:\\Users\\dev\\AppData\\Local\\Microsoft\\WinGet\\Packages\\jdx.mise\\mise.exe",
    dataDir: "C:\\Users\\dev\\AppData\\Local\\mise\\data",
    configDir: "C:\\Users\\dev\\AppData\\Local\\mise\\config",
    shell: "PowerShell 7",
    activated: false,
    shimsOnPath: true,
    shadows: 7
  }
};
