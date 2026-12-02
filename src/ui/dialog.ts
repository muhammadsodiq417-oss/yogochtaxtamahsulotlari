import { signal } from '@preact/signals';

export type DialogName = 'rate' | 'batch' | 'output' | 'closeBatch' | 'clientPay' | 'supplierPay' | 'expense' | 'client' | 'supplier' | 'product' | 'machine' | 'employee' | 'salaryPay' | 'adjust' | 'user' | 'quick' | 'attendance' | 'password' | 'order' | 'recipe' | 'standard' | 'cut' | 'lotPrice';
export const dialog = signal<{ name: DialogName; props?: any } | null>(null);
export const openDialog = (name: DialogName, props?: any) => { dialog.value = { name, props }; };
export const closeDialog = () => { dialog.value = null; };
