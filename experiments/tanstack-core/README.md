# TanStack Query 核心通知路径调查（独立实验，不合并）

调查对象是 TanStack/query 本身，与仲英学辅的适配层无关。固定 main 57aa55454629cf19508cf91aacb3f8e6408412fe（5.108.7）和 query-v6 c14ccc74b283ff9956f0fe3a9a7fdc88f48c83af。已知 #12782 改善框架侧批量快照通知，未修改核心 QueriesObserver；#8604、#8641、#9467 已有复杂度讨论。本实验专门检查没有 combine 的订阅：#notify 仍构造整组属性追踪代理和查询哈希数组，#combineResult 直接返回输入，而订阅者实际收到原始 #result。假设这部分工作没有必要。

实验候选只在无 combine 时跳过代理和哈希生成，仍复制结果数组以保持独立引用，保留有 combine 路径；并非生产补丁。对照核心库直接使用 QueriesObserver + QueryClient，50/100/250/500/1000 个已缓存资源，逐个更新，每组相同数量的更新。单独计数 trackResult 调用，未开启探针的七次交替重复记录墙钟时间。验证通知次数、旧快照不可变、未更新项引用、combine 稳定结果及开启/关闭切换。核心压测不等于 React 页面渲染。尚未运行上游全部测试，后续如确有收益再考虑实际框架场景及完整回归。遵循上游 AI_POLICY.md，不自动提交 Issue 或上游 PR。