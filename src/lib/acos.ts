export const calculateAcos = ({ spend, sales }: { spend: number; sales: number }) => (sales === 0 ? null : spend / sales);

export const calculateAcosPercent = (totals: { spend: number; sales: number }) => {
    const acos = calculateAcos(totals);
    return acos === null ? null : acos * 100;
};
