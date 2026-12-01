// Poseidon2 (BN254) variable-length sponge on std::hash::poseidon2_permutation.
// rate 3, capacity 1, IV = len * 2^64 in state[3]. Matches @aztec/bb.js poseidon2Hash.
use std::hash::poseidon2_permutation;

global TWO_POW_64: Field = 0x10000000000000000;

pub fn hash<let N: u32>(input: [Field; N]) -> Field {
    let mut state: [Field; 4] = [0, 0, 0, (N as Field) * TWO_POW_64];
    // absorb full or partial blocks of 3, one permutation each (zero padded); N = 0 gives one permutation
    let blocks = (N + 2) / 3;
    for b in 0..blocks {
        for k in 0..3 {
            let idx = b * 3 + k;
            if idx < N {
                state[k] += input[idx];
            }
        }
        state = poseidon2_permutation(state);
    }
    if N == 0 {
        state = poseidon2_permutation(state);
    }
    state[0]
}

pub fn hash2(a: Field, b: Field) -> Field {
    hash([a, b])
}

#[test]
fn vec_0() {
    let inp: [Field; 1] = [0];
    assert_eq(hash(inp), 17668610518173883319035856328661308815933580113901672897605691629848497347345);
}

#[test]
fn vec_1() {
    let inp: [Field; 1] = [1];
    assert_eq(hash(inp), 10190015755989328289879378487807721086446093622177241109507523918927702106995);
}

#[test]
fn vec_2() {
    let inp: [Field; 2] = [0, 0];
    assert_eq(hash(inp), 5151499478991301833156025595048985053689893395646836724335623777508747990769);
}

#[test]
fn vec_3() {
    let inp: [Field; 2] = [1, 2];
    assert_eq(hash(inp), 1594597865669602199208529098208508950092942746041644072252494753744672355203);
}

#[test]
fn vec_4() {
    let inp: [Field; 2] = [2, 1];
    assert_eq(hash(inp), 10591929241738333336924991852828005027069195686481204377476723915778181827866);
}

#[test]
fn vec_5() {
    let inp: [Field; 2] = [12345, 67890];
    assert_eq(hash(inp), 21237672559512252822330970190627953170357480977146663661501328503602777403162);
}

#[test]
fn vec_6() {
    let inp: [Field; 3] = [0, 0, 0];
    assert_eq(hash(inp), 19163033434863101369373075514320638235471921054390040431199243683573937251001);
}

#[test]
fn vec_7() {
    let inp: [Field; 3] = [1, 2, 3];
    assert_eq(hash(inp), 16068223842875184682212183064520144190817798559788034419026031423767658184152);
}

#[test]
fn vec_8() {
    let inp: [Field; 4] = [1, 2, 3, 4];
    assert_eq(hash(inp), 8615049788434614272061777381929479688528564767750167561409097996914085376441);
}

#[test]
fn vec_9() {
    let inp: [Field; 2] = [21888242871839275222246405745257275088548364400416034343698204186575808495616, 1];
    assert_eq(hash(inp), 9591268407207215374563684978740251111509116896150133670934218019243905168811);
}

#[test]
fn vec_10() {
    let inp: [Field; 2] = [18446744073709551615, 7];
    assert_eq(hash(inp), 6087093989155498847819874023749828175046069148838771034717670647797293296633);
}

#[test]
fn vec_11() {
    let inp: [Field; 18] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
    assert_eq(hash(inp), 20755215251758333778060192170856019286922722081354246060862956589515048129337);
}
