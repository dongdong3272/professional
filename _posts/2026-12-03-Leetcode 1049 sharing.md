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

For each stone, either skip it or take it if it still fits under the remaining target.

```java
class Solution {

    private int help(int i, int target, int[] stones) {

        if (i == 0) {
            if (stones[0] <= target)
                return stones[0];
            return 0;
        }

        int notTake = help(i - 1, target, stones);

        int take = 0;
        if (stones[i] <= target) {
            take = stones[i] + help(i - 1, target - stones[i], stones);
        }

        return Math.max(take, notTake);
    }

    public int lastStoneWeightII(int[] stones) {

        int total = 0;
        for (int stone : stones) {
            total += stone;
        }

        int target = total / 2;
        int s1 = help(stones.length - 1, target, stones);
        return total - 2 * s1;
    }
}
```

- **Time:** `O(2^N)`
- **Space:** `O(N)` recursion stack

---

## Solution 2: Memoization

State `(i, target)`: best sum `≤ target` using stones `0..i`.

```java
import java.util.Arrays;

class Solution {

    private int help(int i, int target, int[] stones, int[][] dp) {

        if (i == 0) {
            if (stones[0] <= target)
                return stones[0];
            return 0;
        }

        if (dp[i][target] != -1)
            return dp[i][target];

        int notTake = help(i - 1, target, stones, dp);

        int take = 0;
        if (stones[i] <= target) {
            take = stones[i] + help(i - 1, target - stones[i], stones, dp);
        }

        return dp[i][target] = Math.max(take, notTake);
    }

    public int lastStoneWeightII(int[] stones) {

        int n = stones.length;
        int total = 0;
        for (int stone : stones) {
            total += stone;
        }

        int target = total / 2;
        int[][] dp = new int[n][target + 1];
        for (int[] row : dp) {
            Arrays.fill(row, -1);
        }

        int s1 = help(n - 1, target, stones, dp);
        return total - 2 * s1;
    }
}
```

Let `target = total / 2`.

- **Time:** `O(N × target)`
- **Space:** `O(N × target)` table plus `O(N)` stack

---

## Solution 3: Tabulation

Same state, bottom-up:

`dp[i][sum]` = maximum subset sum `≤ sum` using stones `0..i`.

```java
class Solution {

    public int lastStoneWeightII(int[] stones) {

        int n = stones.length;
        int total = 0;
        for (int stone : stones) {
            total += stone;
        }

        int target = total / 2;
        int[][] dp = new int[n][target + 1];

        for (int sum = 0; sum <= target; sum++) {
            if (stones[0] <= sum) {
                dp[0][sum] = stones[0];
            }
        }

        for (int i = 1; i < n; i++) {
            for (int sum = 0; sum <= target; sum++) {

                int notTake = dp[i - 1][sum];

                int take = 0;
                if (stones[i] <= sum) {
                    take = stones[i] + dp[i - 1][sum - stones[i]];
                }

                dp[i][sum] = Math.max(take, notTake);
            }
        }

        int s1 = dp[n - 1][target];
        return total - 2 * s1;
    }
}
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