"use client";

import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Shield } from "lucide-react";
import type { RecordForm } from "@/lib/record-transaction";

// The one Edit / Renew form. A TODA line and Global Search edit the same
// record, so they render the same dialog from this file: same fields, same
// order, same labels, same helper buttons, same wording. Only the submit
// handler differs, because each page refreshes its own list afterwards.

interface RecordEditDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: RecordForm;
  /** Applies the typed or button-set value to the page's form state. */
  onFormChange: (patch: Partial<RecordForm>) => void;
  onSubmit: (event: React.FormEvent) => void;
  /**
   * Opens the certificate preview from inside the form. Global Search passes
   * this so a clerk who arrived from a search does not have to close the
   * dialog, but the form itself is identical either way.
   */
  onShowPreview?: () => void;
}

export default function RecordEditDialog({
  open,
  onOpenChange,
  form,
  onFormChange,
  onSubmit,
  onShowPreview,
}: RecordEditDialogProps) {
  const currentYear = new Date().getFullYear();

  const setToday = () => {
    const now = new Date();
    const value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    onFormChange({ issue_date: value });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[550px] shadow-2xl rounded-2xl">
        <DialogHeader>
          <DialogTitle className="text-2xl font-bold">Edit / Renew Operator</DialogTitle>
          <DialogDescription>Update record details or clear fields to set as Vacant.</DialogDescription>
        </DialogHeader>
        {onShowPreview && (
          <div className="-mt-3">
            <Button
              type="button"
              variant="outline"
              onClick={onShowPreview}
              className="font-bold text-blue-600 hover:text-blue-700 hover:bg-blue-50 dark:hover:bg-blue-950/40 border-blue-200 dark:border-blue-900"
              data-tip-below
              data-tip="Opens the MTOP certificate preview for this operator, where you can print or download it."
            >
              <Shield className="mr-2 h-4 w-4" /> MTOP Certificate Preview
            </Button>
          </div>
        )}
        <form onSubmit={onSubmit} className="space-y-5 mt-2">
          <div className="grid grid-cols-2 gap-5">
            <div className="space-y-2">
              <Label className="font-semibold flex justify-between">SBN No. <span className="text-blue-500 font-normal italic text-xs">Edit to Renew</span></Label>
              <Input
                name="sbn_no"
                value={form.sbn_no}
                onChange={(e) => onFormChange({ sbn_no: e.target.value })}
                className="border-blue-500 bg-blue-50/50 dark:bg-blue-950/20 font-mono text-lg font-bold shadow-inner h-11 w-full"
                required
              />
            </div>
            <div className="space-y-2">
              <Label className="font-semibold">Plate No.</Label>
              <Input name="plate_no" value={form.plate_no} onChange={(e) => onFormChange({ plate_no: e.target.value })} placeholder="Leave blank if None" className="h-11 uppercase" />
            </div>
          </div>
          <div className="space-y-2">
            <Label className="font-semibold">Operator Name</Label>
            <Input name="operator_name" value={form.operator_name} onChange={(e) => onFormChange({ operator_name: e.target.value })} placeholder="Leave blank for Vacant Slot" className="h-11 uppercase" />
          </div>
          <div className="space-y-2">
            <Label className="font-semibold flex justify-between items-center">
              <span>Barangay <span className="text-[10px] text-muted-foreground font-normal ml-1">(* , NAIC, CAVITE is auto-added)</span></span>
            </Label>
            <Input name="address" value={form.address} onChange={(e) => onFormChange({ address: e.target.value })} placeholder="e.g. BANCAAN" className="h-11 uppercase" />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label className="font-semibold">Make</Label>
              <Input name="make" value={form.make} onChange={(e) => onFormChange({ make: e.target.value })} placeholder="e.g. HONDA" className="uppercase" />
            </div>
            <div className="space-y-2">
              <Label className="font-semibold">Driving Route</Label>
              <Input name="driving_route" value={form.driving_route} onChange={(e) => onFormChange({ driving_route: e.target.value })} placeholder="Leave blank to inherit" className="uppercase" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label className="font-semibold">Motor No.</Label>
              <Input name="motor_no" value={form.motor_no} onChange={(e) => onFormChange({ motor_no: e.target.value })} placeholder="Optional" className="uppercase" />
            </div>
            <div className="space-y-2">
              <Label className="font-semibold">Chassis No.</Label>
              <Input name="chassis_no" value={form.chassis_no} onChange={(e) => onFormChange({ chassis_no: e.target.value })} placeholder="Optional" className="uppercase" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 mt-2">
            <div className="space-y-2">
              <Label className="font-semibold flex justify-between items-center">
                <span>Issue Date <span className="text-blue-500 font-normal italic text-[10px] ml-1">Optional Override</span></span>
                <button type="button" onClick={setToday} className="text-[10px] bg-blue-100 text-blue-700 px-2 py-0.5 rounded border border-blue-200 hover:bg-blue-200 transition-colors font-bold shadow-sm cursor-pointer whitespace-nowrap">Set Today</button>
              </Label>
              <Input type="date" name="issue_date" value={form.issue_date} onChange={(e) => onFormChange({ issue_date: e.target.value })} className="h-11 bg-background text-foreground" />
            </div>
            <div className="space-y-2">
              <Label className="font-semibold flex justify-between items-center">
                <span>Valid Until <span className="text-blue-500 font-normal italic text-[10px] ml-1">Optional Override</span></span>
                <button type="button" onClick={() => onFormChange({ valid_until: `${currentYear}-12-31` })} className="text-[10px] bg-blue-100 text-blue-700 px-2 py-0.5 rounded border border-blue-200 hover:bg-blue-200 transition-colors font-bold shadow-sm cursor-pointer whitespace-nowrap">Set Dec 31, {currentYear}</button>
              </Label>
              <Input type="date" name="valid_until" value={form.valid_until} onChange={(e) => onFormChange({ valid_until: e.target.value })} className="h-11 bg-background text-foreground" />
            </div>
          </div>
          <p className="text-xs text-muted-foreground mt-2 italic">* Dates auto-generate for Renewals. For Change Motor, auto-date can be toggled in Settings; otherwise use Set Today.</p>
          <DialogFooter className="pt-4">
            <Button type="submit" className="w-full h-11 text-md font-bold bg-blue-600 hover:bg-blue-700 transition-colors shadow-md text-white">Save Changes</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
