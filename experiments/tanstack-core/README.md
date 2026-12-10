# TanStack Query 核心缺陷调查（独立实验，不合并）

固定 main 57aa55454629cf19508cf91aacb3f8e6408412fe（5.108.7）和 query-v6 c14ccc74b283ff9956f0fe3a9a7fdc88f48c83af。CI 直接从上游提交构建，不加载仲英学辅代码。

## 日期查询键的匹配一致性

官方 Query Keys 文档允许可由 JSON.stringify 序列化且能唯一描述数据的键。Date 可序列化为 ISO 日期，两个不同有效日期产生不同的哈希；但 partialMatchKey 将对象过滤器按 Object.keys 递归比较，普通 Date 无可枚举自有属性。因此怀疑非精确过滤会误匹配不同日期或不匹配同哈希的 ISO 字符串。

测试直接调用 QueryClient / QueryCache：顶层 Date、嵌套 Date、Date 与普通对象、字符串对照、普通对象对照、真正的前缀、同哈希的序列化键。分别检查 findAll、exact:true、invalidateQueries、removeQueries、活跃查询实际重新请求次数。预期与实际均记录；对已知正常对照及 exact 匹配断言。尚不主张所有 JSON.stringify 可序列化对象都必须遵循同一种部分匹配语义，待确认 Date 支持边界。没有修改上游源码。

## 已否定的初始假设

第一轮 #notify 无 combine 时构造代理的假设不成立：#shouldSkipCombine 已包含 !combine。第一轮测试在原版的 combine 行为断言处失败，未取得性能数据；旧脚本及假设从当前分支移除，失败记录保留在 Git 历史与 CI。不要据此提交优化。遵守 TanStack AI_POLICY.md，仅在 fork 内调查。