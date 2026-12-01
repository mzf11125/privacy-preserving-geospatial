// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";

/// ESTIMATE BASELINE, not a deployed feature. Measures the gas of the simplest honest on-chain polygon
/// boundary-intersection test: all-pairs segment crossing (orientation tests) between polygon A (n vertices)
/// and polygon B (m vertices), integer coordinates (degrees * 1e5). It is a LOWER BOUND for a real EUDR
/// check, which would also need point-in-polygon containment, geodesic area of the overlap, and the loss
/// layer stored on-chain. Method and extrapolation: see REPORT.md and scripts/estimate-onchain-gas.mjs.
contract NaivePolygonGasTest is Test {
    function _orient(int256 ax, int256 ay, int256 bx, int256 by, int256 cx, int256 cy) internal pure returns (int256) {
        int256 v = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        return v > 0 ? int256(1) : (v < 0 ? int256(-1) : int256(0));
    }

    /// Proper-crossing test only (collinear/touching cases ignored: another reason this is a lower bound).
    function _segCross(int256[2] memory p1, int256[2] memory p2, int256[2] memory q1, int256[2] memory q2)
        internal
        pure
        returns (bool)
    {
        return _orient(p1[0], p1[1], p2[0], p2[1], q1[0], q1[1]) != _orient(p1[0], p1[1], p2[0], p2[1], q2[0], q2[1])
            && _orient(q1[0], q1[1], q2[0], q2[1], p1[0], p1[1]) != _orient(q1[0], q1[1], q2[0], q2[1], p2[0], p2[1]);
    }

    function boundariesCross(int256[2][] memory a, int256[2][] memory b) public pure returns (bool) {
        uint256 n = a.length;
        uint256 m = b.length;
        for (uint256 i; i < n; i++) {
            int256[2] memory a1 = a[i];
            int256[2] memory a2 = a[(i + 1) % n];
            for (uint256 j; j < m; j++) {
                if (_segCross(a1, a2, b[j], b[(j + 1) % m])) return true;
            }
        }
        return false;
    }

    /// Regular k-gon of radius r around (cx, cy), integer coordinates.
    function _poly(uint256 k, int256 cx, int256 cy, int256 r) internal pure returns (int256[2][] memory p) {
        p = new int256[2][](k);
        for (uint256 i; i < k; i++) {
            // Cheap deterministic ring: points on a diamond-ish loop (shape is irrelevant to gas, no crossing with disjoint B).
            int256 t = int256(i) * 4 * r / int256(k);
            int256 x;
            int256 y;
            if (t < r) { x = r - t; y = t; }
            else if (t < 2 * r) { x = -(t - r); y = r - (t - r); }
            else if (t < 3 * r) { x = -(r - (t - 2 * r)); y = -(t - 2 * r); }
            else { x = t - 3 * r; y = -(r - (t - 3 * r)); }
            p[i] = [cx + x, cy + y];
        }
    }

    function test_gas_matrix() public {
        uint256[5] memory sizes = [uint256(4), 16, 64, 128, 256];
        for (uint256 s; s < sizes.length; s++) {
            uint256 n = sizes[s];
            for (uint256 t; t < 3; t++) {
                uint256 m = sizes[s > t ? s - t : 0] ; // pairs (n,n),(n,n/..)
                if (t == 0) m = n;
                int256[2][] memory a = _poly(n, 0, 0, 1000);
                int256[2][] memory b = _poly(m, 100000, 100000, 1000); // disjoint: no early exit, full n*m work
                uint256 g = gasleft();
                bool c = boundariesCross(a, b);
                uint256 used = g - gasleft();
                assertFalse(c);
                emit log_named_string("NAIVE_GAS", string.concat(vm.toString(n), ",", vm.toString(m), ",", vm.toString(used)));
            }
        }
    }
}
