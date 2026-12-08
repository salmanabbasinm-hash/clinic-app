package com.salman.cms;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(CmsNative.class);
        super.onCreate(savedInstanceState);
    }
}
