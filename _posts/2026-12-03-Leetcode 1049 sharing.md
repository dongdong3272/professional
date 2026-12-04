---
title: 'Leetcode 1049 Sharing'

date: 2026-12-03

permalink: /posts/Leetcode 1049 Sharing

tags:
  - leetcode
  - job-seeking

topics:
  - leetcode
  - algorithms

header:
  teaser: /assets/images/post-covers/leetcode-logo.png
  cover: mark
---

## Problem

Please refer to LeetCode Problem [1049. Last Stone Weight II](https://leetcode.com/problems/last-stone-weight-ii/description/).

You are given an array of integers `stones`, where `stones[i]` is the weight of the `i`-th stone.

On each turn, choose **any two** stones and smash them together. Suppose their weights are `x` and `y` with `x <= y`:

- If `x == y`, both stones are destroyed.
- If `x != y`, the stone of weight `x` is destroyed, and the stone of weight `y` has new weight `y - x`.

At the end there is at most one stone left. Return the **smallest possible** weight of that stone, or `0` if no stones are left.

---

## Why This Problem Is Different

Many problems can be solved by **simulating the process** the statement describes: walking a maze with constraints, costs, and benefits, or spreading rot in [Rotting Oranges](https://leetcode.com/problems/rotting-oranges/). Turning the statement into code is most of the work.

This one is different. Smashing stones is not complicated, but simulating it does not lead to a solution. You have to **convert** it into another problem first. Every solution I read goes through this conversion; none of them skip it.

---

## The Trap: Interval DP on the Array

I quickly decided it was a DP, but my recurrence was wrong. My first idea was an `M × N` table: `answer[i][j]` = the best outcome when we only use stones from index `i` to `j` inclusive (the smallest possible weight—or related objective—after smashes *within that subarray*).

**Base cases** felt natural: one stone → that weight; two stones → their difference.

The recurrence is where it breaks. You cannot reliably build the answer for a large interval from optimal answers on smaller intervals inside it. To minimize the *final* weight globally, you may need a **suboptimal** outcome on a subinterval so that later collisions work out. The interval `[i, j]` is not a self-contained game; choices interact across the whole set.

So local optimality does not compose. You are pushed toward tracking many partial outcomes—or toward a different formulation altogether.

---

## Reframe 1: Two Piles (Partition)

Stop picturing the sequence of smashes. Picture splitting the stones into two groups with total weights `S1` and `S2`.

- `S1 + S2 = total`

The last stone weight is tied to how balanced those piles are. With the usual sign argument (each weight ends up either contributing positively or negatively to the net remainder),

- `difference = |S1 - S2| = |2 * S1 - total|`

To minimize that, make `S1` as close as possible to `total / 2`. The problem becomes:

> Find the **largest** subset sum that does **not exceed** `⌊total / 2⌋`.

If that subset sums to `S1`, the answer is `total - 2 * S1`.

Example: total `24` → target pile about `12`; total `25` → best is `12` or `13` (same final answer).

---

## Reframe 2: ± Signs on Every Weight

Another way to see the same thing: imagine processing the array left to right. Relative to the first stone, each later stone either gets "merged forward" or "smashed now." In the end, **each original weight appears with a plus or minus sign** in a sum; you want that sum's absolute value as small as possible.

That is exactly the partition view above: the positive stones form one pile and the negative stones form the other. This sign assignment, not the step-by-step smashing, is the real model of what collisions can achieve.

Once you have that, the rest is a textbook **0/1 knapsack**:

- **Capacity** (hidden in the story): `target = total / 2`
- **Items**: stone weights, take or leave
- **Goal**: maximize sum in the bag without exceeding capacity

---

## Solution 1: Recursion

`dfs(i, total)` decides, for each stone from index `i` on, whether to put it in pile `S1` (`total` is the current weight of `S1`). Once `S1` reaches half of the sum, or there are no stones left, the difference between the two piles is fixed, so we return it.

```python
class Solution:
    def lastStoneWeightII(self, stones: List[int]) -> int:
        stoneSum = sum(stones)
        target = (stoneSum + 1) // 2

        def dfs(i, total):
            if total >= target or i == len(stones):
                return abs(total - (stoneSum - total))
            return min(dfs(i + 1, total), dfs(i + 1, total + stones[i]))

        return dfs(0, 0)
```

- **Time:** `O(2^N)`
- **Space:** `O(N)` recursion stack

---

## Solution 2: Memoization

The same `(i, total)` states are computed many times, so we cache them.

```python
class Solution:
    def lastStoneWeightII(self, stones: List[int]) -> int:
        stoneSum = sum(stones)
        target = (stoneSum + 1) // 2
        dp = {}

        def dfs(i, total):
            if total >= target or i == len(stones):
                return abs(total - (stoneSum - total))
            if (i, total) in dp:
                return dp[(i, total)]

            dp[(i, total)] = min(dfs(i + 1, total), dfs(i + 1, total + stones[i]))
            return dp[(i, total)]

        return dfs(0, 0)
```

Let `target = total / 2`.

- **Time:** `O(N × target)`
- **Space:** `O(N × target)` cache plus `O(N)` stack

---

## Solution 3: Tabulation

This is the knapsack form directly. `dp[i][t]` = the maximum subset sum `≤ t` using the first `i` stones.

```python
class Solution:
    def lastStoneWeightII(self, stones: List[int]) -> int:
        stoneSum = sum(stones)
        target = stoneSum // 2
        n = len(stones)

        dp = [[0] * (target + 1) for _ in range(n + 1)]

        for i in range(1, n + 1):
            for t in range(target + 1):
                if t >= stones[i - 1]:
                    dp[i][t] = max(dp[i - 1][t], dp[i - 1][t - stones[i - 1]] + stones[i - 1])
                else:
                    dp[i][t] = dp[i - 1][t]

        return stoneSum - 2 * dp[n][target]
```

- **Time:** `O(N × target)`
- **Space:** `O(N × target)`

You can roll the row down to `O(target)` space; the 2D version matches the knapsack picture clearly.

---

## Why I Think It Is Hard, Not Medium

The second DP dimension is a **capacity**, and that capacity, `total / 2`, does not exist in the problem statement. You only get it after the conversion. Without the conversion, it is very hard to realize this is a 2D DP over `(index, capacity)`.

I did not think of the transform right away, even after solving many problems. The reason is inertia: I was used to solving problems **programmatically**, by coding the process, instead of first thinking about them **mathematically**.

That is what makes this problem good. It tests the **mathematical modeling** step.

---

## Key Takeaway

> Do not simulate the smashing. Split the stones into two piles as evenly as possible; the answer is `total - 2 * S1`, where `S1` is the largest subset sum not exceeding `total / 2`.
