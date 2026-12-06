package android.print;

import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;

import java.io.File;

/** Writes the WebView content straight to a real (vector/text) PDF file, no print dialog. Lives in android.print to reach package-private callbacks. */
public class PdfExport {

    public interface Done {
        void ok(File f);
        void fail(String msg);
    }

    public static void export(final PrintDocumentAdapter adapter, final File out, final Done done) {
        try {
            final PrintAttributes attrs = new PrintAttributes.Builder()
                    .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                    .setResolution(new PrintAttributes.Resolution("pdf", "pdf", 600, 600))
                    .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                    .build();
            adapter.onStart();
            adapter.onLayout(null, attrs, new CancellationSignal(), new PrintDocumentAdapter.LayoutResultCallback() {
                @Override
                public void onLayoutFinished(PrintDocumentInfo info, boolean changed) {
                    try {
                        if (out.exists()) out.delete();
                        final ParcelFileDescriptor fd = ParcelFileDescriptor.open(out,
                                ParcelFileDescriptor.MODE_READ_WRITE | ParcelFileDescriptor.MODE_CREATE | ParcelFileDescriptor.MODE_TRUNCATE);
                        adapter.onWrite(new PageRange[]{PageRange.ALL_PAGES}, fd, new CancellationSignal(), new PrintDocumentAdapter.WriteResultCallback() {
                            @Override
                            public void onWriteFinished(PageRange[] pages) {
                                try { fd.close(); } catch (Exception e) { }
                                try { adapter.onFinish(); } catch (Exception e) { }
                                done.ok(out);
                            }

                            @Override
                            public void onWriteFailed(CharSequence error) {
                                try { fd.close(); } catch (Exception e) { }
                                done.fail("write: " + error);
                            }
                        });
                    } catch (Exception e) {
                        done.fail("layout: " + e);
                    }
                }

                @Override
                public void onLayoutFailed(CharSequence error) {
                    done.fail("layout failed: " + error);
                }
            }, null);
        } catch (Throwable e) {
            done.fail("export: " + e);
        }
    }
}
