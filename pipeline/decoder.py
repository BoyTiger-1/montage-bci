"""Filter-bank CSP + shrinkage LDA, written so the browser version (app/js/decoder.js)
can mirror it step for step. Everything works from per-trial covariance matrices, so
dropping an electrode is just taking a sub-matrix."""
import numpy as np

N_FILT = 6       # CSP filters per band (3 from each end)
CSP_REG = 0.01   # diagonal loading for class-mean covariances
LDA_SHRINK = 0.1 # shrinkage toward scaled identity
N_FOLDS = 5


def make_folds(labels, seed):
    """Stratified fold id per trial, deterministic. Exported so JS uses identical folds."""
    rng = np.random.RandomState(seed)
    folds = np.zeros(len(labels), dtype=np.int8)
    for c in (0, 1):
        idx = np.where(labels == c)[0]
        idx = idx[rng.permutation(len(idx))]
        folds[idx] = np.arange(len(idx)) % N_FOLDS
    return folds


def filter_order(k, n=N_FILT):
    out, lo, hi = [], 0, k - 1
    while len(out) < min(n, k):
        out.append(lo); lo += 1
        if len(out) < min(n, k):
            out.append(hi); hi -= 1
    return out


def csp_fit(C, y):
    """C: (n, k, k) covariances of one band. Returns W (k, nf)."""
    k = C.shape[1]
    tr = np.trace(C, axis1=1, axis2=2)[:, None, None]
    Cn = C / tr
    M = []
    for c in (0, 1):
        m = Cn[y == c].mean(axis=0)
        m = m + CSP_REG * np.trace(m) / k * np.eye(k)
        M.append(m)
    L = np.linalg.cholesky(M[0] + M[1])
    Li = np.linalg.inv(L)
    A = Li @ M[0] @ Li.T
    _, U = np.linalg.eigh((A + A.T) / 2)
    W = Li.T @ U
    return W[:, filter_order(k)]


def csp_feat(C, W):
    v = np.einsum("ki,nkl,li->ni", W, C, W)
    return np.log(np.maximum(v, 1e-12))


def lda_fit(X, y):
    m0, m1 = X[y == 0].mean(0), X[y == 1].mean(0)
    Xc = np.concatenate([X[y == 0] - m0, X[y == 1] - m1])
    S = Xc.T @ Xc / max(len(X) - 2, 1)
    d = S.shape[0]
    S = (1 - LDA_SHRINK) * S + LDA_SHRINK * np.trace(S) / d * np.eye(d)
    w = np.linalg.solve(S, m1 - m0)
    b = -w @ (m0 + m1) / 2
    return w, b


def fit_predict(covs, y, tr, te):
    """covs: (n, bands, k, k). Returns decision values for te."""
    Ftr, Fte = [], []
    for b in range(covs.shape[1]):
        W = csp_fit(covs[tr, b], y[tr])
        Ftr.append(csp_feat(covs[tr, b], W))
        Fte.append(csp_feat(covs[te, b], W))
    w, b0 = lda_fit(np.concatenate(Ftr, 1), y[tr])
    return np.concatenate(Fte, 1) @ w + b0


def cv_accuracy(covs, y, folds, chans=None):
    if chans is not None:
        ix = np.asarray(chans)
        covs = covs[:, :, ix][:, :, :, ix]
    correct = 0
    for f in range(N_FOLDS):
        te = folds == f
        tr = ~te
        d = fit_predict(covs, y, tr, te)
        correct += np.sum((d > 0) == (y[te] == 1))
    return correct / len(y)
